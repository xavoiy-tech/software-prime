import { type FormEvent, useId, useMemo, useState } from 'react'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import { Botao, CampoAreaTexto, CampoData, CampoSelecao, CampoTexto, GradeFormulario, Janela, useAviso } from '@/app/ui'
import { Rotulado } from '@/app/ui/Campos'
import {
  atendentePadrao,
  type ClienteCadastro,
  type CondicaoPagamento,
  DOCUMENTOS_FISCAIS,
  type DocumentoFiscal,
  FOLLOW_UP_PADRAO_DIAS,
  type GradePrecos,
  gradeParaPrecos,
  lerInteiro,
  normalizarCondicao,
  opcoesTipoDaFicha,
  padroesNovoCliente,
  precosParaGrade,
  ROTULO_DOCUMENTO_FISCAL,
  ROTULO_UNIDADE_TEXTO,
  regrasComoPJ,
  rotuloTipoCliente,
  type Solicitante,
  type TipoCliente,
  type TipoValor,
  UNIDADES_TEXTO,
  type UnidadeTexto,
  validarCliente,
} from '@/domain/clientes'
import { type Dezmilesimos, formatarDecimalBR, simboloMoeda } from '@/domain/dinheiro'
import { avisoDocumento } from '@/domain/documentos'
import { lerCampoPrecoUnitario, lerCampoValor } from '@/domain/formato'
import type { BaseVencimento } from '@/domain/parcelas'
import {
  ErroVencimentoBaseNaoGravado,
  type FormaPagamentoCliente,
  mensagemDeErroCliente,
  useAlterarAtivoCliente,
  useCondicoesPagamento,
  useConsultores,
  useFormasPagamento,
  useSalvarCliente,
} from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'

interface Props {
  /** null = novo cliente. */
  cliente: ClienteCadastro | null
  aoFechar: () => void
}

/** Ficha do cliente em janela: cadastro, solicitantes, tabela de preço, condições e follow-up. */
export function JanelaCliente({ cliente, aoFechar }: Props) {
  const condicoes = useCondicoesPagamento()
  const formas = useFormasPagamento()
  const consultores = useConsultores()
  const pessoas = usePessoas()

  const consultas = [condicoes, formas, consultores, pessoas]
  // Releitura que falha não desmonta o que está sendo preenchido (T-131).
  const falhou = falhouAoCarregar(consultas)
  const titulo = <>{cliente ? cliente.nome : 'Novo cliente'}</>

  return (
    <Janela aberta aoFechar={aoFechar} titulo={titulo}>
      {falhou ? (
        <p className="erro">Não foi possível carregar o cadastro.</p>
      ) : !condicoes.data || !formas.data || !consultores.data || !pessoas.data ? (
        <p className="nota">Carregando…</p>
      ) : (
        <Formulario
          cliente={cliente}
          condicoes={condicoes.data}
          formas={formas.data}
          consultores={consultores.data.map((p) => ({ id: p.id, nome: p.nome }))}
          pessoas={pessoas.data.map((p) => ({ id: p.id, nome: p.nome }))}
          atendentePadraoId={atendentePadrao(consultores.data)}
          aoFechar={aoFechar}
          desatualizado={consultas.some((c) => c.isError)}
        />
      )}
    </Janela>
  )
}

interface LinhaSolicitante {
  /** Chave só da tela (linhas novas ainda não têm id). */
  chave: string
  id: string | null
  nome: string
  email: string
}

interface FormularioProps {
  cliente: ClienteCadastro | null
  condicoes: Array<CondicaoPagamento & { ativo: boolean }>
  formas: FormaPagamentoCliente[]
  consultores: Array<{ id: string; nome: string }>
  pessoas: Array<{ id: string; nome: string }>
  atendentePadraoId: string | null
  aoFechar: () => void
  /** A última atualização automática falhou: o que está na tela pode estar atrasado. */
  desatualizado: boolean
}

const textoPreco = (v: Dezmilesimos | null) => (v === null ? '' : formatarDecimalBR(v, 4, { minimoCasas: 2 }))
const textoValor = (v: number | null) => (v === null ? '' : formatarDecimalBR(v, 2))
const textoPct = (v: number | null) => (v === null ? '' : formatarDecimalBR(v, 2, { minimoCasas: 0 }))

let contador = 0
const novaChave = () => `s${++contador}`

function Formulario({
  cliente,
  condicoes,
  formas,
  consultores,
  pessoas,
  atendentePadraoId,
  aoFechar,
  desatualizado,
}: FormularioProps) {
  const { avisar } = useAviso()
  const salvar = useSalvarCliente()
  const alterarAtivo = useAlterarAtivoCliente()
  const idBv = useId()

  const padroes = useMemo(() => padroesNovoCliente(cliente ? cliente.tipo : 'pf'), [cliente])
  const grade0 = useMemo(() => precosParaGrade(cliente?.precos ?? []), [cliente?.precos])

  const [nome, setNome] = useState(cliente?.nome ?? '')
  // Cliente gravado sem tipo (T-126) abre em branco e continua em branco se ninguém escolher; o novo nasce pessoa física.
  const [tipo, setTipo] = useState<TipoCliente | null>(cliente ? cliente.tipo : 'pf')
  const [documento, setDocumento] = useState(cliente?.documento ?? '')
  const [endereco, setEndereco] = useState(cliente?.endereco ?? '')
  const [email, setEmail] = useState(cliente?.email ?? '')
  const [telefone, setTelefone] = useState(cliente?.telefone ?? '')
  const [desde, setDesde] = useState(cliente?.clienteDesde ?? '')
  const [atendente, setAtendente] = useState(cliente?.atendenteId ?? atendentePadraoId ?? '')
  const [solicitantes, setSolicitantes] = useState<LinhaSolicitante[]>(() =>
    (cliente?.solicitantes ?? []).map((s) => ({ chave: novaChave(), id: s.id, nome: s.nome, email: s.email })),
  )

  const [simVer, setSimVer] = useState(textoPreco(grade0.simples.versao))
  const [simTrad, setSimTrad] = useState(textoPreco(grade0.simples.traducao))
  const [simUn, setSimUn] = useState<UnidadeTexto>(grade0.simples.unidade)
  const [jurVer, setJurVer] = useState(textoPreco(grade0.juramentada.versao))
  const [jurTrad, setJurTrad] = useState(textoPreco(grade0.juramentada.traducao))
  const [jurUn, setJurUn] = useState<UnidadeTexto>(grade0.juramentada.unidade)
  const [rev, setRev] = useState(textoPreco(grade0.revisao.valor))
  const [revUn, setRevUn] = useState<UnidadeTexto>(grade0.revisao.unidade)
  const [diag, setDiag] = useState(textoPreco(grade0.diagramacaoPagina))
  const [imagens, setImagens] = useState(textoPreco(grade0.imagem))

  const [valorMinimo, setValorMinimo] = useState(textoValor(cliente?.valorMinimo ?? null))
  const [urgencia, setUrgencia] = useState(textoPct(cliente?.urgenciaPct ?? padroes.urgenciaPct))
  const [bvTipo, setBvTipo] = useState<TipoValor>(cliente?.bvTipo ?? padroes.bvTipo)
  const [bvValor, setBvValor] = useState(
    cliente?.bvValor == null ? '' : cliente.bvTipo === 'pct' ? textoPct(cliente.bvValor) : textoValor(cliente.bvValor),
  )

  const [condicao, setCondicao] = useState(
    cliente ? (cliente.condicaoPagamento ?? '') : (padroes.condicaoPagamento ?? ''),
  )
  const [diasMensal, setDiasMensal] = useState(
    cliente?.condicaoPagamento === 'mensal' && cliente.condicaoDias ? String(cliente.condicaoDias) : '',
  )
  const [textoOutro, setTextoOutro] = useState(
    cliente?.condicaoTexto ??
      (cliente?.condicaoPagamento === 'outro' && cliente.condicaoDias
        ? `${cliente.condicaoDias} dias após a entrega do serviço`
        : ''),
  )
  const [docFiscal, setDocFiscal] = useState<DocumentoFiscal>(cliente?.documentoFiscal ?? padroes.documentoFiscal)
  const [vencBase, setVencBase] = useState<BaseVencimento>(cliente?.vencimentoBase ?? 'entrega')
  const [forma, setForma] = useState(cliente?.formaPagamento ?? '')
  const [trabalho, setTrabalho] = useState(cliente?.particularidadesTrabalho ?? '')
  const [financeiro, setFinanceiro] = useState(cliente?.particularidadesFinanceiro ?? '')
  const [obs, setObs] = useState(cliente?.obs ?? '')
  const [fupUltimo, setFupUltimo] = useState(cliente?.followUpUltimo ?? '')
  const [fupDias, setFupDias] = useState(String(cliente?.followUpDias ?? FOLLOW_UP_PADRAO_DIAS))

  // Depois de um salvamento parcial a janela passa a editar o cliente já gravado (sem cadastrar em duplicado).
  const [salvo, setSalvo] = useState<{ id: string; atualizadoEm: string | undefined } | null>(null)
  const [erros, setErros] = useState<string[]>([])
  const [confirmando, setConfirmando] = useState(false)

  const simbolo = simboloMoeda('BRL')
  const ocupado = salvar.isPending || alterarAtivo.isPending
  const aviso = avisoDocumento(tipo, documento)

  const opcoesAtendente = useMemo(() => {
    const lista = [...consultores]
    const atual = cliente?.atendenteId
    if (atual && !lista.some((p) => p.id === atual)) {
      const p = pessoas.find((x) => x.id === atual)
      if (p) lista.push(p)
    }
    return [{ valor: '', rotulo: '' }, ...lista.map((p) => ({ valor: p.id, rotulo: p.nome }))]
  }, [consultores, pessoas, cliente?.atendenteId])

  const opcoesCondicao = [
    { valor: '', rotulo: '' },
    ...condicoes
      .filter((c) => c.ativo || c.codigo === cliente?.condicaoPagamento)
      .map((c) => ({ valor: c.codigo, rotulo: c.nome })),
  ]
  const opcoesForma = [
    { valor: '', rotulo: '' },
    ...formas
      .filter((f) => f.ativo || f.codigo === cliente?.formaPagamento)
      .map((f) => ({ valor: f.codigo, rotulo: f.nome })),
  ]
  const opcoesUnidade = UNIDADES_TEXTO.map((u) => ({ valor: u, rotulo: ROTULO_UNIDADE_TEXTO[u] }))

  /** Cliente novo: ao trocar o tipo, condição e documento fiscal acompanham o padrão se ninguém mexeu neles. */
  function mudarTipo(novo: TipoCliente | null) {
    if (!cliente) {
      const antigo = padroesNovoCliente(tipo)
      const novos = padroesNovoCliente(novo)
      if (condicao === (antigo.condicaoPagamento ?? '')) setCondicao(novos.condicaoPagamento ?? '')
      if (docFiscal === antigo.documentoFiscal) setDocFiscal(novos.documentoFiscal)
    }
    setTipo(novo)
  }

  function mudarSolicitante(chave: string, parte: Partial<LinhaSolicitante>) {
    setSolicitantes((atual) => atual.map((s) => (s.chave === chave ? { ...s, ...parte } : s)))
  }

  async function aoSalvar(e: FormEvent) {
    e.preventDefault()
    const mensagens: string[] = []

    const preco = (rotulo: string, texto: string): Dezmilesimos | null => {
      const l = lerCampoPrecoUnitario(texto)
      if (!l.valido) mensagens.push(`${rotulo}: ${l.erro ?? 'valor inválido'}`)
      return l.dezmilesimos
    }
    const grade: GradePrecos = {
      simples: {
        versao: preco('Simples · versão', simVer),
        traducao: preco('Simples · tradução', simTrad),
        unidade: simUn,
      },
      juramentada: {
        versao: preco('Juramentada · versão', jurVer),
        traducao: preco('Juramentada · tradução', jurTrad),
        unidade: jurUn,
      },
      revisao: { valor: preco('Revisão', rev), unidade: revUn },
      diagramacaoPagina: preco('Diagramação', diag),
      imagem: preco('Imagens', imagens),
    }

    const valor = (rotulo: string, texto: string): number | null => {
      const l = lerCampoValor(texto)
      if (!l.valido) mensagens.push(`${rotulo}: valor inválido`)
      return l.centavos
    }
    const valorMinimoLido = valor('Valor mínimo por orçamento', valorMinimo)
    const urgenciaLida = valor('Urgência', urgencia)
    const bvLido = valor('B.V.', bvValor)

    const followDias = lerInteiro(fupDias)
    const diasLidos = lerInteiro(diasMensal)
    if (!diasLidos.valido) mensagens.push('O prazo em dias deve ser um número inteiro, zero ou mais')

    const cond = normalizarCondicao({ codigo: condicao || null, dias: diasLidos.valor, texto: textoOutro }, condicoes)
    mensagens.push(
      ...validarCliente({
        nome,
        valorMinimo: valorMinimoLido,
        urgenciaPct: urgenciaLida ?? 0,
        bvTipo,
        bvValor: bvLido,
        followUpDias: followDias.valido ? followDias.valor : 0,
        condicaoDias: cond.codigo === 'mensal' ? cond.dias : null,
      }),
    )

    const unicas = [...new Set(mensagens)]
    if (unicas.length) {
      setErros(unicas)
      return
    }
    setErros([])

    const solicitantesLimpos: Solicitante[] = solicitantes
      .filter((s) => s.nome.trim() !== '')
      .map((s) => ({ id: s.id, nome: s.nome.trim(), email: s.email.trim() }))

    try {
      await salvar.mutateAsync({
        id: salvo?.id ?? cliente?.id,
        atualizadoEmLido: salvo ? salvo.atualizadoEm : cliente?.atualizadoEm,
        nome: nome.trim(),
        tipo,
        email: email.trim(),
        telefone: telefone.trim(),
        clienteDesde: desde || null,
        atendenteId: atendente || null,
        moeda: 'BRL',
        valorMinimo: valorMinimoLido,
        urgenciaPct: urgenciaLida ?? 0,
        bvTipo,
        bvValor: bvLido,
        condicao: cond,
        documentoFiscal: docFiscal,
        vencimentoBase: vencBase,
        vencimentoBaseLida: cliente?.vencimentoBase,
        formaPagamento: forma || null,
        particularidadesTrabalho: trabalho,
        particularidadesFinanceiro: financeiro,
        obs,
        followUpUltimo: fupUltimo || null,
        followUpDias: followDias.valor ?? FOLLOW_UP_PADRAO_DIAS,
        documento: documento.trim(),
        endereco: endereco.trim(),
        solicitantes: solicitantesLimpos,
        precos: gradeParaPrecos(grade),
      })
      avisar(cliente ? 'Cliente atualizado' : 'Cliente cadastrado')
      aoFechar()
    } catch (erro) {
      if (erro instanceof ErroVencimentoBaseNaoGravado) {
        setSalvo({ id: erro.idSalvo, atualizadoEm: erro.atualizadoEm })
      }
      setErros([mensagemDeErroCliente(erro)])
    }
  }

  async function aoAlterarAtivo(ativo: boolean) {
    if (!cliente) return
    if (!ativo && !confirmando) {
      setConfirmando(true)
      return
    }
    try {
      await alterarAtivo.mutateAsync({ id: cliente.id, ativo })
      avisar(ativo ? 'Cliente reativado' : 'Cliente desativado')
      aoFechar()
    } catch (erro) {
      setErros([mensagemDeErroCliente(erro)])
      setConfirmando(false)
    }
  }

  return (
    <form className="ficha" onSubmit={aoSalvar} noValidate>
      <fieldset className="ficha-campos">
        <GradeFormulario>
          <CampoTexto
            rotulo="Nome / razão social"
            largura="linha"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            required
          />
          <CampoSelecao
            rotulo="Tipo"
            opcoes={opcoesTipoDaFicha(cliente?.tipo, tipo).map((t) => ({
              valor: t ?? '',
              rotulo: rotuloTipoCliente(t),
            }))}
            value={tipo ?? ''}
            onChange={(e) => mudarTipo((e.target.value || null) as TipoCliente | null)}
          />
          <CampoTexto rotulo="CPF / CNPJ / Tax ID" value={documento} onChange={(e) => setDocumento(e.target.value)} />
          <CampoTexto
            rotulo="Endereço"
            largura="dupla"
            value={endereco}
            onChange={(e) => setEndereco(e.target.value)}
          />
          <CampoTexto
            rotulo="E-mail"
            tipo="email"
            largura="dupla"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <CampoTexto
            rotulo="Telefone / WhatsApp"
            tipo="tel"
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
          />
          <CampoData rotulo="Cliente desde" value={desde} onChange={(e) => setDesde(e.target.value)} />
          <CampoSelecao
            rotulo="Atendido por"
            opcoes={opcoesAtendente}
            value={atendente}
            onChange={(e) => setAtendente(e.target.value)}
          />
        </GradeFormulario>
        {aviso && <p className="nota">{`${aviso}: confira o número.`}</p>}

        {regrasComoPJ(tipo) && (
          <>
            <div className="ficha-linha">
              <h3>Solicitantes</h3>
              <Botao
                tamanho="pequeno"
                onClick={() => setSolicitantes((a) => [...a, { chave: novaChave(), id: null, nome: '', email: '' }])}
              >
                + Solicitante
              </Botao>
            </div>
            {solicitantes.map((s, i) => (
              <div className="ficha-linha ficha-linha-fim ficha-solicitante" key={s.chave}>
                <CampoTexto
                  rotulo={`Solicitante ${i + 1}`}
                  value={s.nome}
                  onChange={(e) => mudarSolicitante(s.chave, { nome: e.target.value })}
                />
                <CampoTexto
                  rotulo="E-mail"
                  tipo="email"
                  value={s.email}
                  onChange={(e) => mudarSolicitante(s.chave, { email: e.target.value })}
                />
                <Botao
                  tamanho="linha"
                  aria-label="Remover solicitante"
                  onClick={() => setSolicitantes((a) => a.filter((x) => x.chave !== s.chave))}
                >
                  ×
                </Botao>
              </div>
            ))}
          </>
        )}

        <h3>Informações de cobrança</h3>
        <div className="grade-precos">
          <span />
          <b className="cab">Versão ({simbolo})</b>
          <b className="cab">Tradução ({simbolo})</b>
          <b className="cab">Cobrança</b>

          <span>Simples</span>
          <input
            className="num"
            inputMode="decimal"
            aria-label="Simples · versão"
            value={simVer}
            onChange={(e) => setSimVer(e.target.value)}
          />
          <input
            className="num"
            inputMode="decimal"
            aria-label="Simples · tradução"
            value={simTrad}
            onChange={(e) => setSimTrad(e.target.value)}
          />
          <select
            aria-label="Simples · unidade"
            value={simUn}
            onChange={(e) => setSimUn(e.target.value as UnidadeTexto)}
          >
            {opcoesUnidade.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>

          <span>Juramentada</span>
          <input
            className="num"
            inputMode="decimal"
            aria-label="Juramentada · versão"
            value={jurVer}
            onChange={(e) => setJurVer(e.target.value)}
          />
          <input
            className="num"
            inputMode="decimal"
            aria-label="Juramentada · tradução"
            value={jurTrad}
            onChange={(e) => setJurTrad(e.target.value)}
          />
          <select
            aria-label="Juramentada · unidade"
            value={jurUn}
            onChange={(e) => setJurUn(e.target.value as UnidadeTexto)}
          >
            {opcoesUnidade.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>

          <span>Revisão ({simbolo})</span>
          <input
            className="num"
            inputMode="decimal"
            aria-label="Revisão"
            value={rev}
            onChange={(e) => setRev(e.target.value)}
          />
          <span />
          <select
            aria-label="Revisão · unidade"
            value={revUn}
            onChange={(e) => setRevUn(e.target.value as UnidadeTexto)}
          >
            {opcoesUnidade.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>
        </div>

        <GradeFormulario>
          <CampoTexto
            rotulo={`Diagramação (${simbolo}/página)`}
            className="num"
            inputMode="decimal"
            title="Diagramação ou editoração, por página"
            value={diag}
            onChange={(e) => setDiag(e.target.value)}
          />
          <CampoTexto
            rotulo={`Imagens (${simbolo}/imagem)`}
            className="num"
            inputMode="decimal"
            title="Imagens diagramadas, por imagem"
            value={imagens}
            onChange={(e) => setImagens(e.target.value)}
          />
          <CampoTexto
            rotulo={`Valor mínimo por orçamento (${simbolo})`}
            className="num"
            inputMode="decimal"
            title="Valor mínimo cobrado por orçamento, independentemente da quantidade de laudas"
            value={valorMinimo}
            onChange={(e) => setValorMinimo(e.target.value)}
          />
          <CampoTexto
            rotulo="Urgência (%)"
            className="num"
            inputMode="decimal"
            value={urgencia}
            onChange={(e) => setUrgencia(e.target.value)}
          />
          <Rotulado rotulo="B.V. (comissão)" id={idBv}>
            <span className="ficha-linha">
              <input
                id={idBv}
                className="num"
                inputMode="decimal"
                value={bvValor}
                onChange={(e) => setBvValor(e.target.value)}
              />
              <select aria-label="Tipo de B.V." value={bvTipo} onChange={(e) => setBvTipo(e.target.value as TipoValor)}>
                <option value="pct">%</option>
                <option value="valor">{simbolo}</option>
              </select>
            </span>
          </Rotulado>
          <CampoSelecao
            rotulo="Condição de pagamento"
            largura="dupla"
            opcoes={opcoesCondicao}
            value={condicao}
            onChange={(e) => setCondicao(e.target.value)}
          />
          <CampoSelecao
            rotulo="Documento fiscal"
            largura="dupla"
            opcoes={DOCUMENTOS_FISCAIS.map((d) => ({ valor: d, rotulo: ROTULO_DOCUMENTO_FISCAL[d] }))}
            value={docFiscal}
            onChange={(e) => setDocFiscal(e.target.value as DocumentoFiscal)}
          />
          <CampoSelecao
            rotulo="Vencimento conta da"
            opcoes={[
              { valor: 'entrega', rotulo: 'Entrega do serviço' },
              { valor: 'nota', rotulo: 'Emissão da nota' },
            ]}
            value={vencBase}
            onChange={(e) => setVencBase(e.target.value as BaseVencimento)}
          />
          {condicao === 'mensal' && (
            <CampoTexto
              rotulo="Prazo (dias)"
              inputMode="numeric"
              value={diasMensal}
              onChange={(e) => setDiasMensal(e.target.value)}
            />
          )}
          {condicao === 'outro' && (
            <CampoTexto
              rotulo="Especificar"
              largura="dupla"
              value={textoOutro}
              onChange={(e) => setTextoOutro(e.target.value)}
            />
          )}
          <CampoSelecao
            rotulo="Forma de pagamento"
            opcoes={opcoesForma}
            value={forma}
            onChange={(e) => setForma(e.target.value)}
          />
        </GradeFormulario>

        <CampoAreaTexto
          rotulo="Particularidades do trabalho"
          rows={4}
          value={trabalho}
          onChange={(e) => setTrabalho(e.target.value)}
        />
        <CampoAreaTexto
          rotulo="Particularidades do financeiro"
          rows={3}
          value={financeiro}
          onChange={(e) => setFinanceiro(e.target.value)}
        />
        <CampoAreaTexto rotulo="Observações" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />

        <h3>Follow-up</h3>
        <GradeFormulario>
          <CampoData rotulo="Último follow-up" value={fupUltimo} onChange={(e) => setFupUltimo(e.target.value)} />
          <CampoTexto
            rotulo="Repetir a cada (dias)"
            inputMode="numeric"
            title="Intervalo entre follow-ups"
            value={fupDias}
            onChange={(e) => setFupDias(e.target.value)}
          />
        </GradeFormulario>
      </fieldset>

      {desatualizado && (
        <p className="aviso-texto" role="status">
          Não foi possível atualizar o cadastro. O que você preencheu continua aqui.
        </p>
      )}

      {erros.length > 0 && (
        <div role="alert">
          {erros.map((m) => (
            <p key={m} className="erro">
              {m}
            </p>
          ))}
        </div>
      )}

      <div className="ficha-acoes">
        {cliente?.ativo && (
          <Botao variante="perigo" onClick={() => aoAlterarAtivo(false)} disabled={ocupado}>
            {confirmando ? 'Confirmar desativação' : 'Desativar'}
          </Botao>
        )}
        {cliente && !cliente.ativo && (
          <Botao onClick={() => aoAlterarAtivo(true)} disabled={ocupado}>
            Reativar
          </Botao>
        )}
        <span className="espaco" />
        <Botao variante="primario" type="submit" disabled={ocupado}>
          Salvar
        </Botao>
      </div>
    </form>
  )
}
