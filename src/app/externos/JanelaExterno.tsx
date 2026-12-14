import { type FormEvent, useId, useMemo, useState } from 'react'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import {
  Autocompletar,
  Botao,
  CaixaMarcar,
  CampoAreaTexto,
  CampoSelecao,
  CampoTexto,
  GradeFormulario,
  Janela,
  useAviso,
} from '@/app/ui'
import { Rotulado } from '@/app/ui/Campos'
import { formatarDocumento, soDigitos, validarCpfOuCnpj } from '@/domain/documentos'
import {
  adicionarPar,
  agruparIdiomas,
  CATEGORIAS_EXTERNO,
  type CategoriaExterno,
  chavePar,
  type IdiomaOpcao,
  inverterPar,
  type Par,
  prioridadesValidas,
  ROTULO_CATEGORIA,
  removerPar,
  validarExterno,
} from '@/domain/externos'
import {
  type OpcaoQuandoPagar,
  opcaoQuandoPagar,
  opcoesQuandoPagar,
  pagamentoDaOpcao,
  validarPagamento,
} from '@/domain/pagamentoFornecedor'
import { type LinhaRegra, linhasParaRegras, regraParaLinha } from '@/domain/regrasCobranca'
import { useAuth } from '@/lib/auth'
import { useTiposEtapa } from '@/lib/equipe'
import {
  type DadosSensiveis,
  type ExternoCadastro,
  type FormaPagamento,
  mensagemDeErroExterno,
  type Prioridades,
  useAlterarAtivoExterno,
  useDadosSensiveis,
  useFormasPagamentoFornecedor,
  useIdiomas,
  usePrioridades,
  useSalvarExterno,
} from '@/lib/externos'
import { EditorRegras } from './EditorRegras'

interface Props {
  /** null = novo executor externo. */
  externo: ExternoCadastro | null
  /** Todos os externos: as variantes já usadas viram sugestões. */
  externos: ExternoCadastro[]
  aoFechar: () => void
}

/** Ficha do executor externo. Coordenação edita; financeiro vê tudo, sem gravar (a RLS garante no banco). */
export function JanelaExterno({ externo, externos, aoFechar }: Props) {
  const { pessoa } = useAuth()
  const podeEditar = pessoa?.perfil === 'coordenacao'
  const verSensiveis = podeEditar || pessoa?.perfil === 'financeiro'

  const idiomas = useIdiomas()
  const formas = useFormasPagamentoFornecedor()
  const etapas = useTiposEtapa()
  const sensiveis = useDadosSensiveis(externo?.id ?? null, verSensiveis)
  const prioridades = usePrioridades(externo?.id ?? null, podeEditar)

  const consultas = [idiomas, formas, etapas, sensiveis, prioridades]
  // Releitura que falha não desmonta o que está sendo preenchido (T-131).
  const falhou = falhouAoCarregar(consultas)
  const pronto = !!idiomas.data && !!formas.data && !!etapas.data && !sensiveis.isLoading && !prioridades.isLoading

  return (
    <Janela aberta aoFechar={aoFechar} titulo={externo ? externo.nome : 'Novo executor externo'}>
      {falhou ? (
        <p className="erro">Não foi possível carregar o cadastro.</p>
      ) : !pronto || !idiomas.data || !formas.data || !etapas.data ? (
        <p className="nota">Carregando…</p>
      ) : (
        <Formulario
          externo={externo}
          externos={externos}
          idiomas={idiomas.data}
          formas={formas.data}
          nomesEtapas={Object.fromEntries(etapas.data.map((t) => [t.codigo, t.nome]))}
          sensiveis={sensiveis.data ?? null}
          prioridades={prioridades.data ?? null}
          podeEditar={podeEditar}
          verSensiveis={verSensiveis}
          aoFechar={aoFechar}
          desatualizado={consultas.some((c) => c.isError)}
        />
      )}
    </Janela>
  )
}

interface FormularioProps {
  externo: ExternoCadastro | null
  externos: ExternoCadastro[]
  idiomas: IdiomaOpcao[]
  formas: FormaPagamento[]
  nomesEtapas: Record<string, string>
  sensiveis: DadosSensiveis | null
  prioridades: Prioridades | null
  podeEditar: boolean
  verSensiveis: boolean
  aoFechar: () => void
  /** A última atualização automática falhou: o que está na tela pode estar atrasado. */
  desatualizado: boolean
}

function SeletorIdioma({
  rotulo,
  valor,
  aoMudar,
  idiomas,
  emUso,
}: {
  rotulo: string
  valor: string
  aoMudar: (codigo: string) => void
  idiomas: IdiomaOpcao[]
  emUso: ReadonlySet<string>
}) {
  const id = useId()
  const { maisComuns, outros } = agruparIdiomas(idiomas, emUso)
  return (
    <Rotulado rotulo={rotulo} id={id}>
      <select id={id} value={valor} onChange={(e) => aoMudar(e.target.value)}>
        <option value="" />
        <optgroup label="Mais comuns">
          {maisComuns.map((i) => (
            <option key={i.codigo} value={i.codigo}>
              {i.nome}
            </option>
          ))}
        </optgroup>
        <optgroup label="Todos">
          {outros.map((i) => (
            <option key={i.codigo} value={i.codigo}>
              {i.nome}
            </option>
          ))}
        </optgroup>
      </select>
    </Rotulado>
  )
}

function Formulario({
  externo,
  externos,
  idiomas,
  formas,
  nomesEtapas,
  sensiveis,
  prioridades,
  podeEditar,
  verSensiveis,
  aoFechar,
  desatualizado,
}: FormularioProps) {
  const { avisar } = useAviso()
  const salvar = useSalvarExterno()
  const alterarAtivo = useAlterarAtivoExterno()

  const [num, setNum] = useState(externo?.num ?? '')
  const [nome, setNome] = useState(externo?.nome ?? '')
  const [email, setEmail] = useState(externo?.email ?? '')
  const [telefone, setTelefone] = useState(externo?.telefone ?? '')
  const [categorias, setCategorias] = useState<CategoriaExterno[]>(externo ? [...externo.categorias] : ['simples'])
  const [assinatura, setAssinatura] = useState(prioridades?.assinatura ?? false)
  const [traducao, setTraducao] = useState(prioridades?.traducao ?? false)
  const [pares, setPares] = useState<Par[]>(externo ? [...externo.pares] : [])
  const [de, setDe] = useState('')
  const [para, setPara] = useState('')
  const [doisSentidos, setDoisSentidos] = useState(false)
  const [temVariante, setTemVariante] = useState(!!externo?.variante)
  const [variante, setVariante] = useState(externo?.variante ?? '')
  const [linhas, setLinhas] = useState<LinhaRegra[]>(() => (externo?.regras ?? []).map(regraParaLinha))
  const [formaPagamento, setFormaPagamento] = useState(externo?.formaPagamento ?? '')
  const [opcaoPagar, setOpcaoPagar] = useState<OpcaoQuandoPagar>(
    externo ? opcaoQuandoPagar(externo.pagamento.modo, externo.pagamento.dias) : 'd30',
  )
  const [dias, setDias] = useState(externo?.pagamento.dias ? String(externo.pagamento.dias) : '')
  const [textoPagar, setTextoPagar] = useState(externo?.pagamento.texto ?? '')
  const [documento, setDocumento] = useState(formatarDocumento(sensiveis?.documento ?? ''))
  const [titular, setTitular] = useState(sensiveis?.titular ?? '')
  const [dadosPagamento, setDadosPagamento] = useState(sensiveis?.dadosPagamento ?? '')
  const [obs, setObs] = useState(externo?.obs ?? '')
  const [erros, setErros] = useState<string[]>([])
  const [errosValores, setErrosValores] = useState<string[]>([])
  const [confirmando, setConfirmando] = useState(false)

  const nomeIdioma = useMemo(() => new Map(idiomas.map((i) => [i.codigo, i.nome])), [idiomas])
  const emUso = useMemo(() => new Set(pares.flatMap((p) => [p.origem, p.destino])), [pares])
  const variantesUsadas = useMemo(
    () => [...new Set(externos.map((x) => x.variante).filter((v): v is string => !!v))].sort(),
    [externos],
  )
  const juramentado = categorias.includes('juramentada')
  const ocupado = salvar.isPending || alterarAtivo.isPending
  const textoPar = (p: Par) => `${nomeIdioma.get(p.origem) ?? p.origem} → ${nomeIdioma.get(p.destino) ?? p.destino}`

  const opcoesForma = [
    { valor: '', rotulo: '' },
    ...formas
      .filter((f) => f.ativo || f.codigo === externo?.formaPagamento)
      .map((f) => ({ valor: f.codigo, rotulo: f.nome })),
  ]
  const opcoesPagar = opcoesQuandoPagar(
    externo && (externo.pagamento.modo === 'antecipado' || externo.pagamento.modo === 'combinado')
      ? externo.pagamento.modo
      : null,
  )

  function alternarCategoria(c: CategoriaExterno, marcada: boolean) {
    setCategorias((atual) => (marcada ? [...atual, c] : atual.filter((x) => x !== c)))
    if (c === 'juramentada' && !marcada) setAssinatura(false)
  }

  function incluirPar() {
    if (!de && !para) return
    const r = adicionarPar(pares, de, para, doisSentidos)
    if ('erro' in r) {
      setErros([r.erro])
      return
    }
    setErros([])
    setPares(r.pares)
    setDe('')
    setPara('')
  }

  async function aoSalvar(e: FormEvent) {
    e.preventDefault()
    const mensagens: string[] = []

    // Par escolhido e ainda não adicionado entra ao salvar.
    let paresFinais = pares
    if (de && para) {
      const r = adicionarPar(pares, de, para, doisSentidos)
      if ('erro' in r) mensagens.push(r.erro)
      else paresFinais = r.pares
    }

    mensagens.push(...validarExterno({ num, nome, categorias, temVariante, variante }))
    const diasLidos = /^\d+$/.test(dias.trim()) ? Number(dias.trim()) : null
    const pagamento = pagamentoDaOpcao(opcaoPagar, diasLidos, textoPagar)
    mensagens.push(...validarPagamento(pagamento))
    const prior = { assinatura: assinatura && juramentado, traducao }
    if (!prioridadesValidas(categorias, prior))
      mensagens.push('A marca de assinatura só vale para Tradutor Juramentado')
    if (verSensiveis && !validarCpfOuCnpj(documento)) mensagens.push('CPF ou CNPJ inválido')

    const lidas = linhasParaRegras(linhas, nomesEtapas)
    setErrosValores('erros' in lidas ? lidas.erros : [])

    if (mensagens.length || 'erros' in lidas) {
      setErros(mensagens)
      return
    }
    setErros([])

    try {
      await salvar.mutateAsync({
        id: externo?.id,
        atualizadoEmLido: externo?.atualizadoEm,
        num: num.trim(),
        nome: nome.trim(),
        email: email.trim(),
        telefone: telefone.trim(),
        obs,
        categorias,
        variante: temVariante ? variante.trim() : '',
        formaPagamento: formaPagamento || null,
        pagamento,
        pares: paresFinais,
        regras: lidas.regras,
        prioridades: prior,
        dadosSensiveis: verSensiveis ? { documento: soDigitos(documento), titular, dadosPagamento } : null,
      })
      avisar(externo ? 'Executor externo atualizado' : 'Executor externo cadastrado')
      aoFechar()
    } catch (erro) {
      setErros([mensagemDeErroExterno(erro)])
    }
  }

  async function aoAlterarAtivo(ativo: boolean) {
    if (!externo) return
    if (!ativo && !confirmando) {
      setConfirmando(true)
      return
    }
    try {
      await alterarAtivo.mutateAsync({ id: externo.id, ativo })
      avisar(ativo ? 'Executor externo reativado' : 'Executor externo desativado')
      aoFechar()
    } catch (erro) {
      setErros([mensagemDeErroExterno(erro)])
      setConfirmando(false)
    }
  }

  return (
    <form className="ficha" onSubmit={aoSalvar} noValidate>
      <fieldset className="ficha-campos" disabled={!podeEditar}>
        <GradeFormulario>
          <CampoTexto rotulo="Nº" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} />
          <CampoTexto rotulo="Nome" largura="dupla" value={nome} onChange={(e) => setNome(e.target.value)} required />
        </GradeFormulario>

        <h3>Contato</h3>
        <GradeFormulario>
          <CampoTexto
            rotulo="E-mail"
            tipo="email"
            largura="dupla"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <CampoTexto
            rotulo="Telefone / celular"
            tipo="tel"
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
          />
        </GradeFormulario>

        <h3>Categoria</h3>
        <div className="ficha-linha">
          {CATEGORIAS_EXTERNO.map((c) => (
            <CaixaMarcar
              key={c}
              rotulo={ROTULO_CATEGORIA[c]}
              checked={categorias.includes(c)}
              onChange={(e) => alternarCategoria(c, e.target.checked)}
            />
          ))}
        </div>

        {podeEditar && (
          <>
            <h3>Lista de executores</h3>
            <div className="ficha-linha">
              {juramentado && (
                <CaixaMarcar
                  rotulo="Entre os mais comuns na assinatura"
                  checked={assinatura}
                  onChange={(e) => setAssinatura(e.target.checked)}
                />
              )}
              <CaixaMarcar
                rotulo="Entre os mais comuns na tradução"
                checked={traducao}
                onChange={(e) => setTraducao(e.target.checked)}
              />
            </div>
          </>
        )}

        <h3>Pares de idioma</h3>
        <div className="ficha-linha">
          {pares.length === 0 && <span className="nota">Nenhum par cadastrado.</span>}
          {pares.map((p) => {
            const inverso = pares.some((x) => x.origem === p.destino && x.destino === p.origem)
            return (
              <span className="par" key={chavePar(p)}>
                {textoPar(p)}
                {!inverso && podeEditar && (
                  <Botao
                    tamanho="linha"
                    title="Adicionar também o sentido contrário"
                    onClick={() => setPares((atual) => inverterPar(atual, p))}
                  >
                    ⇄ contrário
                  </Botao>
                )}
                {podeEditar && (
                  <Botao tamanho="linha" aria-label="Remover par" onClick={() => setPares((a) => removerPar(a, p))}>
                    ×
                  </Botao>
                )}
              </span>
            )
          })}
        </div>
        {podeEditar && (
          <div className="ficha-linha ficha-linha-fim">
            <SeletorIdioma rotulo="De" valor={de} aoMudar={setDe} idiomas={idiomas} emUso={emUso} />
            <SeletorIdioma rotulo="Para" valor={para} aoMudar={setPara} idiomas={idiomas} emUso={emUso} />
            <CaixaMarcar
              rotulo="Nos dois sentidos"
              checked={doisSentidos}
              onChange={(e) => setDoisSentidos(e.target.checked)}
            />
            <Botao tamanho="pequeno" onClick={incluirPar}>
              Adicionar
            </Botao>
          </div>
        )}

        <div className="ficha-linha">
          <CaixaMarcar
            rotulo="Traduz uma variante específica"
            checked={temVariante}
            onChange={(e) => setTemVariante(e.target.checked)}
          />
          {temVariante && (
            <Autocompletar
              rotulo="Qual variante?"
              opcoes={variantesUsadas.map((v) => ({ valor: v, rotulo: v }))}
              valor={variante}
              aoMudar={(v) => setVariante(v)}
              permitirLivre
              disabled={!podeEditar}
            />
          )}
        </div>

        <h3>Valores que cobra</h3>
        <EditorRegras
          linhas={linhas}
          aoMudar={setLinhas}
          nomesEtapas={nomesEtapas}
          erros={errosValores}
          podeEditar={podeEditar}
        />

        <h3>Pagamento</h3>
        <GradeFormulario>
          <CampoSelecao
            rotulo="Forma de pagamento"
            opcoes={opcoesForma}
            value={formaPagamento}
            onChange={(e) => setFormaPagamento(e.target.value)}
          />
          <CampoSelecao
            rotulo="Quando pagar"
            largura="dupla"
            opcoes={opcoesPagar.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
            value={opcaoPagar}
            onChange={(e) => setOpcaoPagar(e.target.value as OpcaoQuandoPagar)}
          />
          {opcaoPagar === 'dias' && (
            <CampoTexto
              rotulo="Quantos dias após a entrega?"
              inputMode="numeric"
              value={dias}
              onChange={(e) => setDias(e.target.value)}
            />
          )}
          {opcaoPagar === 'outro' && (
            <CampoTexto
              rotulo="Descreva a forma de pagamento"
              largura="dupla"
              value={textoPagar}
              onChange={(e) => setTextoPagar(e.target.value)}
            />
          )}
        </GradeFormulario>

        {verSensiveis && (
          <>
            <h3>Dados para pagamento</h3>
            <GradeFormulario>
              <CampoTexto
                rotulo="CPF ou CNPJ"
                inputMode="numeric"
                value={documento}
                onChange={(e) => setDocumento(e.target.value)}
              />
              <CampoTexto
                rotulo="Titular da conta"
                largura="dupla"
                value={titular}
                onChange={(e) => setTitular(e.target.value)}
              />
              <CampoTexto
                rotulo="Dados para pagamento"
                largura="linha"
                value={dadosPagamento}
                onChange={(e) => setDadosPagamento(e.target.value)}
              />
            </GradeFormulario>
          </>
        )}

        <CampoAreaTexto rotulo="Observações" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />
      </fieldset>

      {desatualizado && (
        <p className="aviso-texto" role="status">
          Não foi possível atualizar o cadastro.{podeEditar && ' O que você preencheu continua aqui.'}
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

      {podeEditar && (
        <div className="ficha-acoes">
          {externo?.ativo && (
            <Botao variante="perigo" onClick={() => aoAlterarAtivo(false)} disabled={ocupado}>
              {confirmando ? 'Confirmar desativação' : 'Desativar'}
            </Botao>
          )}
          {externo && !externo.ativo && (
            <Botao onClick={() => aoAlterarAtivo(true)} disabled={ocupado}>
              Reativar
            </Botao>
          )}
          <span className="espaco" />
          <Botao variante="primario" type="submit" disabled={ocupado}>
            Salvar
          </Botao>
        </div>
      )}
    </form>
  )
}
