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
  type Coluna,
  FalhaAoCarregar,
  GradeFormulario,
  Tabela,
  useAviso,
} from '@/app/ui'
import {
  type CampoConfiguracao,
  formatarCnpj,
  MODELOS_WORD,
  type ModeloWord,
  ROTULO_MODELO_WORD,
  ROTULO_TIPO_CHAVE_PIX,
  ROTULO_TIPO_CHAVE_PIX_CONSULTOR,
  soDigitos,
  TIPOS_CHAVE_PIX,
  TIPOS_CHAVE_PIX_CONSULTOR,
  type TipoChavePix,
  type TipoChavePixConsultor,
  validarChavePixConsultor,
  validarConfiguracao,
} from '@/domain/configuracao'
import { ordenarEquipe } from '@/domain/equipe'
import { useAuth } from '@/lib/auth'
import {
  type AssinaturaConsultor,
  type ConfiguracaoEmpresa,
  mensagemDeErroConfiguracao,
  type PixDoConsultor,
  useAssinaturas,
  useConfiguracaoEmpresa,
  usePixDosConsultores,
  useSalvarAssinaturas,
  useSalvarConfiguracao,
  useSalvarPixDosConsultores,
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
import { AcoesAssinatura, BlocoModelosWord } from './ModelosWord'
import { BlocoPrecosPadrao, useEdicaoPrecosPadrao } from './PrecosPadrao'

const OPCOES_TIPO_PIX = [
  { valor: '', rotulo: '—' },
  ...TIPOS_CHAVE_PIX.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_CHAVE_PIX[t] })),
]

const OPCOES_TIPO_PIX_CONSULTOR = [
  { valor: '', rotulo: '—' },
  ...TIPOS_CHAVE_PIX_CONSULTOR.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_CHAVE_PIX_CONSULTOR[t] })),
]

const OPCOES_MODELO = MODELOS_WORD.map((m) => ({ valor: m, rotulo: ROTULO_MODELO_WORD[m] }))

/** Configurações da empresa: só a coordenação vê (aba e rota); a RLS garante no banco. */
export function Configuracoes() {
  const { pessoa } = useAuth()
  // Quem não é coordenação é redirecionado: nem faz as consultas.
  const habilitada = pessoa?.perfil === 'coordenacao'
  const config = useConfiguracaoEmpresa(habilitada)
  const assinaturas = useAssinaturas(habilitada)
  const pixDosConsultores = usePixDosConsultores(habilitada)
  const pessoas = usePessoas()
  const modelos = useModelosWord(habilitada)
  const precosPadrao = usePrecosPadrao(habilitada)
  const idiomas = useIdiomasDoFormulario()

  if (pessoa && pessoa.perfil !== 'coordenacao') return <Navigate to="/" replace />
  const consultas = [config, assinaturas, pixDosConsultores, pessoas, modelos, precosPadrao, idiomas]
  // Só a falta do dado tira a tela; releitura que falha vira aviso e o digitado fica (T-131).
  if (falhouAoCarregar(consultas)) return <FalhaAoCarregar mensagem="Não foi possível carregar as configurações." />
  if (
    !config.data ||
    !assinaturas.data ||
    !pixDosConsultores.data ||
    !pessoas.data ||
    !modelos.data ||
    !precosPadrao.data ||
    !idiomas.data
  )
    return <Carregando />

  return (
    <Formulario
      inicial={config.data}
      pessoas={pessoas.data}
      assinaturas={assinaturas.data}
      pixDosConsultores={pixDosConsultores.data}
      modelos={modelos.data}
      precosPadrao={precosPadrao.data}
      idiomas={idiomas.data}
      desatualizado={consultas.some((c) => c.isError)}
    />
  )
}

type AlteracaoAssinatura = { cargo?: string; modelo?: ModeloWord }
type AlteracaoPix = { tipo?: TipoChavePixConsultor | ''; chave?: string }

/** Um só botão Salvar para a tela inteira: grava a empresa, as assinaturas, o Pix e a tabela de preços alterados. */
function Formulario({
  inicial,
  pessoas,
  assinaturas,
  pixDosConsultores,
  modelos,
  precosPadrao,
  idiomas,
  desatualizado,
}: {
  inicial: ConfiguracaoEmpresa
  pessoas: PessoaCadastro[]
  assinaturas: AssinaturaConsultor[]
  pixDosConsultores: PixDoConsultor[]
  modelos: ModeloDocumento[]
  precosPadrao: PrecoPadraoCadastro[]
  idiomas: IdiomaDaLista[]
  desatualizado: boolean
}) {
  const { avisar } = useAviso()
  const salvarConfiguracao = useSalvarConfiguracao()
  const salvarAssinaturas = useSalvarAssinaturas()
  const salvarPix = useSalvarPixDosConsultores()
  const salvarPrecos = useGravarPrecosPadrao()
  const edicaoPrecos = useEdicaoPrecosPadrao(precosPadrao)
  const [erroAoSalvar, setErroAoSalvar] = useState<string | null>(null)
  const gravando =
    salvarConfiguracao.isPending || salvarAssinaturas.isPending || salvarPix.isPending || salvarPrecos.isPending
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

  // Chave Pix própria do consultor (T-121): em branco, vale a chave da empresa.
  const pixSalvos = new Map(pixDosConsultores.map((p) => [p.pessoaId, p]))
  const pixSalvoDe = (id: string) => ({
    tipo: pixSalvos.get(id)?.tipo ?? ('' as const),
    chave: pixSalvos.get(id)?.chave ?? '',
  })
  const [pixAlterados, setPixAlterados] = useState<Record<string, AlteracaoPix>>({})
  const [errosPix, setErrosPix] = useState<Record<string, string>>({})
  const tipoPixDe = (id: string): TipoChavePixConsultor | '' => pixAlterados[id]?.tipo ?? pixSalvoDe(id).tipo
  const chavePixDe = (id: string) => pixAlterados[id]?.chave ?? pixSalvoDe(id).chave
  const mudarPix = (id: string, parte: AlteracaoPix) => {
    setPixAlterados((a) => ({ ...a, [id]: { ...a[id], ...parte } }))
    setErrosPix(({ [id]: _, ...resto }) => resto)
  }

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

    // Chave Pix dos consultores: só as linhas alteradas, conferidas antes de gravar qualquer coisa.
    const pixPendentes = consultores.filter(
      (p) => tipoPixDe(p.id) !== pixSalvoDe(p.id).tipo || chavePixDe(p.id).trim() !== pixSalvoDe(p.id).chave,
    )
    const novosErrosPix: Record<string, string> = {}
    for (const p of pixPendentes) {
      const tipoDoConsultor = tipoPixDe(p.id)
      const erro = validarChavePixConsultor({
        chave: chavePixDe(p.id),
        tipo: tipoDoConsultor === '' ? null : tipoDoConsultor,
      })
      if (erro) novosErrosPix[p.id] = `${p.nome}: ${erro.mensagem}`
    }
    setErrosPix(novosErrosPix)
    const precosAlterados = edicaoPrecos.conferir()
    if (precosAlterados === null) setErroAoSalvar('Corrija os preços destacados na tabela de preços. Nada foi salvo.')
    if (Object.keys(novos).length > 0 || Object.keys(novosErrosPix).length > 0 || precosAlterados === null) return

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
      await salvarPix.mutateAsync(
        pixPendentes.map((p) => {
          const tipoDoConsultor = tipoPixDe(p.id)
          return { pessoaId: p.id, chave: chavePixDe(p.id), tipo: tipoDoConsultor === '' ? null : tipoDoConsultor }
        }),
      )
      setAlterados({})
      setPixAlterados({})
      if (precosAlterados.length > 0) {
        try {
          await salvarPrecos.mutateAsync(precosAlterados)
        } catch (erro) {
          setErroAoSalvar(
            `Os dados da empresa, as assinaturas e o Pix foram salvos. Os preços não: ${mensagemDeErroPrecosPadrao(erro)}`,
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

      <BlocoPrecosPadrao linhas={precosPadrao} idiomas={idiomas} edicao={edicaoPrecos} />

      <BlocoModelosWord modelos={modelos} />

      <BlocoAssinaturas
        consultores={consultores}
        cargoDe={cargoDe}
        modeloDe={modeloDe}
        temImagem={(id) => !!salvas.get(id)?.imagemAssinaturaPath}
        mudar={mudar}
        tipoPixDe={tipoPixDe}
        chavePixDe={chavePixDe}
        mudarPix={mudarPix}
        errosPix={Object.values(errosPix)}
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
  tipoPixDe,
  chavePixDe,
  mudarPix,
  errosPix,
}: {
  consultores: PessoaCadastro[]
  cargoDe: (id: string) => string
  modeloDe: (id: string) => ModeloWord
  temImagem: (id: string) => boolean
  mudar: (id: string, parte: AlteracaoAssinatura) => void
  tipoPixDe: (id: string) => TipoChavePixConsultor | ''
  chavePixDe: (id: string) => string
  mudarPix: (id: string, parte: AlteracaoPix) => void
  errosPix: string[]
}) {
  const colunas: Coluna<PessoaCadastro>[] = [
    { id: 'pessoa', titulo: 'Pessoa', celula: (p) => <b>{p.nome}</b> },
    { id: 'assinatura', titulo: 'Nome de assinatura', celula: (p) => p.nomeAssinatura ?? p.nome },
    {
      id: 'cargo',
      titulo: 'Cargo',
      celula: (p) => (
        <input
          type="text"
          aria-label={`Cargo de ${p.nome}`}
          value={cargoDe(p.id)}
          onChange={(e) => mudar(p.id, { cargo: e.target.value })}
        />
      ),
    },
    {
      id: 'modelo',
      titulo: 'Modelo de Word',
      celula: (p) => (
        <select
          aria-label={`Modelo de Word de ${p.nome}`}
          value={modeloDe(p.id)}
          onChange={(e) => mudar(p.id, { modelo: e.target.value as ModeloWord })}
        >
          {OPCOES_MODELO.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
      ),
    },
    {
      id: 'tipoPix',
      titulo: 'Tipo da chave Pix',
      celula: (p) => (
        <select
          aria-label={`Tipo da chave Pix de ${p.nome}`}
          value={tipoPixDe(p.id)}
          onChange={(e) => mudarPix(p.id, { tipo: e.target.value as TipoChavePixConsultor | '' })}
        >
          {OPCOES_TIPO_PIX_CONSULTOR.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
      ),
    },
    {
      id: 'chavePix',
      titulo: 'Chave Pix',
      celula: (p) => (
        <input
          type="text"
          aria-label={`Chave Pix de ${p.nome}`}
          value={chavePixDe(p.id)}
          autoComplete="off"
          onChange={(e) => mudarPix(p.id, { chave: e.target.value })}
        />
      ),
    },
    {
      id: 'imagem',
      titulo: 'Assinatura',
      largura: '1%',
      celula: (p) => <AcoesAssinatura pessoaId={p.id} nome={p.nome} temImagem={temImagem(p.id)} />,
    },
  ]

  return (
    <section className="card bloco">
      <h3>Assinaturas por consultor</h3>
      <p className="nota">Em branco, vale a chave Pix da empresa.</p>
      {errosPix.map((mensagem) => (
        <p key={mensagem} className="erro" role="alert">
          {mensagem}
        </p>
      ))}
      <Tabela
        colunas={colunas}
        linhas={consultores}
        chave={(p) => p.id}
        vazio="Nenhuma pessoa de coordenação ou comercial cadastrada."
      />
    </section>
  )
}
