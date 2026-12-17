import { type FormEvent, useState } from 'react'
import { Navigate } from 'react-router'
import { BlocoImpostoPadrao } from '@/app/financeiro/BlocoImpostoPadrao'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import {
  Botao,
  CampoSelecao,
  CampoTexto,
  CampoValor,
  Carregando,
  FalhaAoCarregar,
  GradeFormulario,
  useAviso,
} from '@/app/ui'
import {
  type CampoConfiguracao,
  formatarCnpj,
  MODELOS_WORD,
  type ModeloWord,
  ROTULO_MODELO_WORD,
  ROTULO_TIPO_CHAVE_PIX,
  soDigitos,
  TIPOS_CHAVE_PIX,
  type TipoChavePix,
  validarConfiguracao,
} from '@/domain/configuracao'
import { ordenarEquipe } from '@/domain/equipe'
import { useAuth } from '@/lib/auth'
import {
  type AssinaturaConsultor,
  type ConfiguracaoEmpresa,
  mensagemDeErroConfiguracao,
  useAssinaturas,
  useConfiguracaoEmpresa,
  useSalvarAssinaturas,
  useSalvarConfiguracao,
} from '@/lib/configuracao'
import { type PessoaCadastro, usePessoas } from '@/lib/equipe'
import { type ModeloDocumento, useModelosWord } from '@/lib/modelosWord'
import { type IdiomaDaLista, useIdiomasDoFormulario } from '@/lib/orcamentos'
import {
  mensagemDeErroPrecosPadrao,
  type PrecoPadraoCadastro,
  useGravarPrecosPadrao,
  usePrecosPadrao,
} from '@/lib/precosPadrao'
import { BlocoJanelaDeDesfazer } from './BlocoJanelaDeDesfazer'
import { AcoesAssinatura, BlocoModelosWord } from './ModelosWord'
import { BlocoPrecosPadrao, useEdicaoPrecosPadrao } from './PrecosPadrao'

const OPCOES_TIPO_PIX = [
  { valor: '', rotulo: '—' },
  ...TIPOS_CHAVE_PIX.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_CHAVE_PIX[t] })),
]

const OPCOES_MODELO = MODELOS_WORD.map((m) => ({ valor: m, rotulo: ROTULO_MODELO_WORD[m] }))

/** Configurações da empresa: só a coordenação vê (aba e rota); a RLS garante no banco. */
export function Configuracoes() {
  const { pessoa } = useAuth()
  // Quem não é coordenação é redirecionado: nem faz as consultas.
  const habilitada = pessoa?.perfil === 'coordenacao'
  const config = useConfiguracaoEmpresa(habilitada)
  const assinaturas = useAssinaturas(habilitada)
  const pessoas = usePessoas()
  const modelos = useModelosWord(habilitada)
  const precosPadrao = usePrecosPadrao(habilitada)
  const idiomas = useIdiomasDoFormulario()

  if (pessoa && pessoa.perfil !== 'coordenacao') return <Navigate to="/" replace />
  const consultas = [config, assinaturas, pessoas, modelos, precosPadrao, idiomas]
  // Só a falta do dado tira a tela; releitura que falha vira aviso e o digitado fica (T-131).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar as configurações." />
  if (!config.data || !assinaturas.data || !pessoas.data || !modelos.data || !precosPadrao.data || !idiomas.data)
    return <Carregando />

  return (
    <Formulario
      inicial={config.data}
      pessoas={pessoas.data}
      assinaturas={assinaturas.data}
      modelos={modelos.data}
      precosPadrao={precosPadrao.data}
      idiomas={idiomas.data}
      desatualizado={consultas.some((c) => c.isError)}
    />
  )
}

type AlteracaoAssinatura = { cargo?: string; modelo?: ModeloWord }

/** Um só botão Salvar para a tela inteira: grava a empresa, as assinaturas e a tabela de preços alterados. */
function Formulario({
  inicial,
  pessoas,
  assinaturas,
  modelos,
  precosPadrao,
  idiomas,
  desatualizado,
}: {
  inicial: ConfiguracaoEmpresa
  pessoas: PessoaCadastro[]
  assinaturas: AssinaturaConsultor[]
  modelos: ModeloDocumento[]
  precosPadrao: PrecoPadraoCadastro[]
  idiomas: IdiomaDaLista[]
  desatualizado: boolean
}) {
  const { avisar } = useAviso()
  const salvarConfiguracao = useSalvarConfiguracao()
  const salvarAssinaturas = useSalvarAssinaturas()
  const salvarPrecos = useGravarPrecosPadrao()
  const edicaoPrecos = useEdicaoPrecosPadrao(precosPadrao)
  const [erroAoSalvar, setErroAoSalvar] = useState<string | null>(null)
  const gravando = salvarConfiguracao.isPending || salvarAssinaturas.isPending || salvarPrecos.isPending
  const [razaoSocial, setRazaoSocial] = useState(inicial.razaoSocial ?? '')
  const [cnpj, setCnpj] = useState(formatarCnpj(inicial.cnpj ?? ''))
  const [tipoPix, setTipoPix] = useState<TipoChavePix | ''>(inicial.tipoChavePix ?? '')
  const [chavePix, setChavePix] = useState(inicial.chavePix ?? '')
  const [titularPix, setTitularPix] = useState(inicial.titularPix ?? '')
  const [banco, setBanco] = useState(inicial.banco ?? '')
  const [agencia, setAgencia] = useState(inicial.agencia ?? '')
  const [conta, setConta] = useState(inicial.conta ?? '')
  const [apostila, setApostila] = useState(inicial.precoApostila)
  const [apostilaValida, setApostilaValida] = useState(true)
  const [firma, setFirma] = useState(inicial.precoReconhecimentoFirma)
  const [firmaValida, setFirmaValida] = useState(true)
  const [erros, setErros] = useState<Partial<Record<CampoConfiguracao, string>>>({})

  const consultores = ordenarEquipe(
    pessoas.filter((p) => p.tipo === 'INT' && p.ativo && (p.perfil === 'comercial' || p.perfil === 'coordenacao')),
  )
  const salvas = new Map(assinaturas.map((a) => [a.pessoaId, a]))
  const salvoDe = (id: string) => ({
    cargo: salvas.get(id)?.cargo ?? '',
    modelo: salvas.get(id)?.modeloWord ?? 'padrao',
  })
  // Só o que a pessoa mexeu fica aqui; o resto vem do banco.
  const [alterados, setAlterados] = useState<Record<string, AlteracaoAssinatura>>({})
  const cargoDe = (id: string) => alterados[id]?.cargo ?? salvoDe(id).cargo
  const modeloDe = (id: string): ModeloWord => alterados[id]?.modelo ?? salvoDe(id).modelo
  const mudar = (id: string, parte: AlteracaoAssinatura) =>
    setAlterados((a) => ({ ...a, [id]: { ...a[id], ...parte } }))

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErroAoSalvar(null)
    const novos: Partial<Record<CampoConfiguracao, string>> = {}
    if (!apostilaValida) novos.precoApostila = 'Valor inválido'
    if (!firmaValida) novos.precoReconhecimentoFirma = 'Valor inválido'

    const tipo = tipoPix === '' ? null : tipoPix
    const dados = {
      cnpj,
      chavePix,
      tipoChavePix: tipo,
      precoApostila: apostila,
      precoReconhecimentoFirma: firma,
    }
    for (const erro of validarConfiguracao(dados)) novos[erro.campo] ??= erro.mensagem
    setErros(novos)

    const precosAlterados = edicaoPrecos.conferir()
    if (precosAlterados === null) setErroAoSalvar('Corrija os preços destacados na tabela de preços. Nada foi salvo.')
    if (Object.keys(novos).length > 0 || precosAlterados === null) return

    try {
      await salvarConfiguracao.mutateAsync({
        ...dados,
        cnpj: soDigitos(cnpj),
        razaoSocial,
        titularPix,
        banco,
        agencia,
        conta,
      })
      const pendentes = consultores.filter(
        (p) => cargoDe(p.id) !== salvoDe(p.id).cargo || modeloDe(p.id) !== salvoDe(p.id).modelo,
      )
      await salvarAssinaturas.mutateAsync(
        pendentes.map((p) => ({ pessoaId: p.id, cargo: cargoDe(p.id), modeloWord: modeloDe(p.id) })),
      )
      setAlterados({})
      if (precosAlterados.length > 0) {
        try {
          await salvarPrecos.mutateAsync(precosAlterados)
        } catch (erro) {
          setErroAoSalvar(
            `Os dados da empresa e as assinaturas foram salvos. Os preços não: ${mensagemDeErroPrecosPadrao(erro)}`,
          )
          return
        }
      }
      edicaoPrecos.limpar()
      avisar('Salvo')
    } catch (erro) {
      // Fica na tela até a próxima tentativa; o que foi gravado antes do erro já está salvo.
      setErroAoSalvar(
        `Os preços não foram salvos. Parte dos dados da empresa pode não ter sido salva: ${mensagemDeErroConfiguracao(erro)}`,
      )
    }
  }

  return (
    <form onSubmit={enviar} noValidate>
      <div className="cabecalho-tela">
        <h1>Configurações</h1>
        <Botao type="submit" variante="primario" disabled={gravando}>
          Salvar
        </Botao>
      </div>

      {erroAoSalvar && (
        <p className="erro" role="alert">
          {erroAoSalvar}
        </p>
      )}

      {desatualizado && (
        <p className="erro" role="alert">
          Não foi possível atualizar as configurações. O que você preencheu continua aqui.
        </p>
      )}

      <section className="card bloco">
        <h3>Empresa, banco e Pix</h3>
        <GradeFormulario>
          <CampoTexto
            rotulo="Razão social"
            largura="dupla"
            value={razaoSocial}
            onChange={(e) => setRazaoSocial(e.target.value)}
          />
          <CampoTexto
            rotulo="CNPJ"
            largura="dupla"
            value={cnpj}
            erro={erros.cnpj}
            inputMode="numeric"
            onChange={(e) => setCnpj(e.target.value)}
            onBlur={() => setCnpj((atual) => formatarCnpj(atual))}
          />
          <CampoTexto rotulo="Banco" largura="dupla" value={banco} onChange={(e) => setBanco(e.target.value)} />
          <CampoTexto rotulo="Agência" value={agencia} onChange={(e) => setAgencia(e.target.value)} />
          <CampoTexto rotulo="Conta" value={conta} onChange={(e) => setConta(e.target.value)} />
          <CampoSelecao
            rotulo="Tipo da chave Pix"
            value={tipoPix}
            erro={erros.tipoChavePix}
            opcoes={OPCOES_TIPO_PIX}
            onChange={(e) => setTipoPix(e.target.value as TipoChavePix | '')}
          />
          <CampoTexto
            rotulo="Chave Pix"
            largura="dupla"
            value={chavePix}
            erro={erros.chavePix}
            onChange={(e) => setChavePix(e.target.value)}
          />
          <CampoTexto
            rotulo="Titular do Pix"
            largura="dupla"
            value={titularPix}
            onChange={(e) => setTitularPix(e.target.value)}
          />
        </GradeFormulario>
      </section>

      <section className="card bloco">
        <h3>Preços padrão</h3>
        <GradeFormulario>
          <CampoValor
            rotulo="Apostila (R$)"
            centavos={apostila}
            erro={erros.precoApostila}
            aoMudar={(c, v) => {
              setApostila(c)
              setApostilaValida(v)
            }}
          />
          <CampoValor
            rotulo="Reconhecimento de firma (R$)"
            centavos={firma}
            erro={erros.precoReconhecimentoFirma}
            aoMudar={(c, v) => {
              setFirma(c)
              setFirmaValida(v)
            }}
          />
        </GradeFormulario>
      </section>

      <BlocoImpostoPadrao atual={inicial.impostoPct} />

      <BlocoJanelaDeDesfazer atual={inicial.janelaDesfazerS} />

      <BlocoPrecosPadrao linhas={precosPadrao} idiomas={idiomas} edicao={edicaoPrecos} />

      <BlocoModelosWord modelos={modelos} />

      <BlocoAssinaturas
        consultores={consultores}
        cargoDe={cargoDe}
        modeloDe={modeloDe}
        temImagem={(id) => !!salvas.get(id)?.imagemAssinaturaPath}
        mudar={mudar}
      />
    </form>
  )
}

function BlocoAssinaturas({
  consultores,
  cargoDe,
  modeloDe,
  temImagem,
  mudar,
}: {
  consultores: PessoaCadastro[]
  cargoDe: (id: string) => string
  modeloDe: (id: string) => ModeloWord
  temImagem: (id: string) => boolean
  mudar: (id: string, parte: AlteracaoAssinatura) => void
}) {
  return (
    <section className="card bloco">
      <h3>Assinaturas por consultor</h3>
      {consultores.length === 0 && <p className="vazio">Nenhuma pessoa de coordenação ou comercial cadastrada.</p>}
      {/* Um bloco por consultor (e não uma tabela): cargo e modelo aparecem inteiros. */}
      {consultores.map((p) => (
        <section key={p.id} className="consultor-assinatura" aria-label={p.nome}>
          <p>
            <b>{p.nome}</b>
            {p.nomeAssinatura && p.nomeAssinatura !== p.nome && (
              <span className="nota-celula"> · assina como {p.nomeAssinatura}</span>
            )}
          </p>
          <GradeFormulario>
            <CampoTexto
              rotulo="Cargo"
              largura="dupla"
              aria-label={`Cargo de ${p.nome}`}
              value={cargoDe(p.id)}
              onChange={(e) => mudar(p.id, { cargo: e.target.value })}
            />
            <CampoSelecao
              rotulo="Modelo de Word"
              aria-label={`Modelo de Word de ${p.nome}`}
              opcoes={OPCOES_MODELO}
              value={modeloDe(p.id)}
              onChange={(e) => mudar(p.id, { modelo: e.target.value as ModeloWord })}
            />
          </GradeFormulario>
          <span className="ficha-linha">
            <span className="campo-rotulo">Assinatura</span>
            <AcoesAssinatura pessoaId={p.id} nome={p.nome} temImagem={temImagem(p.id)} />
          </span>
        </section>
      ))}
    </section>
  )
}
