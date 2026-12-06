import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { Botao, CampoAreaTexto, Etiqueta, EtiquetaStatus, Janela, useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import type { PessoaEquipe } from '@/domain/equipe'
import { proximoNumeroPrevisto } from '@/domain/numeracao'
import { type ContextoDoCalculo, calcularOrcamento } from '@/domain/orcamento/calculo'
import { type EstadoDoFormulario, normalizar } from '@/domain/orcamento/formulario'
import { clienteDoEstado, estadoInicial } from '@/domain/orcamento/formularioCabecalho'
import { chaveDoCampo } from '@/domain/orcamento/formularioGravacao'
import type { ItemGravavel, OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { itemParaPrazo } from '@/domain/orcamento/gravacao'
import { textoDoRascunho } from '@/domain/orcamento/rascunho'
import { etapasVisiveis } from '@/domain/orcamento/revelacao'
import { nomeDaPasta, perfilPode } from '@/domain/orcamento/transicoes'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import { sugerirPrazo } from '@/domain/prazo-orcamento'
import { useAuth } from '@/lib/auth'
import { useClientes, useCondicoesPagamento, useConsultores, useFormasPagamento } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { useCalendario } from '@/lib/feriados'
import { useCatalogoDeIdiomas, useNumeracao } from '@/lib/listaOrcamentos'
import { useIdiomasDoFormulario, useOrcamento, useParametrosDoOrcamento, useTemJob } from '@/lib/orcamentos'
import { BlocoDoItem } from './formulario/BlocoDoItem'
import { Cabecalho } from './formulario/Cabecalho'
import { type Acao, type CadastrosDoFormulario, ProvedorDoFormulario } from './formulario/ProvedorDoFormulario'
import { SecaoPrazo } from './formulario/SecaoPrazo'
import { SecaoServicos } from './formulario/SecaoServicos'
import { SecaoValores } from './formulario/SecaoValores'
import { copiarTexto, useGravarOrcamento } from './formulario/useGravarOrcamento'
import { useRascunho } from './formulario/useRascunho'

export interface JanelaOrcamentoProps {
  /** `null` = orçamento novo. */
  orcamentoId: string | null
  aberta: boolean
  aoFechar: () => void
}

const novoId = () => crypto.randomUUID()

/**
 * Formulário do orçamento em janela (T-54, N-22). Carrega os cadastros, abre em edição (novo) ou só leitura
 * (salvo, com "Editar orçamento"), e monta as seções pelo `useFormularioOrcamento`. Arquivos, valores e prazo
 * completos são das T-55, T-56 e T-57.
 */
export function JanelaOrcamento({ orcamentoId, aberta, aoFechar }: JanelaOrcamentoProps) {
  if (!aberta) return null
  return <Carregador orcamentoIdInicial={orcamentoId} aoFechar={aoFechar} />
}

function Carregador({ orcamentoIdInicial, aoFechar }: { orcamentoIdInicial: string | null; aoFechar: () => void }) {
  const { pessoa } = useAuth()
  const [id, setId] = useState(orcamentoIdInicial)
  const [versao, setVersao] = useState(0)
  // Quem salva orçamento é quem reserva número (coordenação e comercial; o banco garante, T-51/T-52).
  const podeEditarPerfil = perfilPode('reservar_numero_orcamento', pessoa?.perfil ?? null)

  const orcamento = useOrcamento(id)
  const temJob = useTemJob(id)
  const clientes = useClientes()
  const pessoas = usePessoas()
  const consultores = useConsultores()
  const catalogo = useCatalogoDeIdiomas()
  const idiomas = useIdiomasDoFormulario()
  const parametros = useParametrosDoOrcamento()
  const calendario = useCalendario()
  const condicoes = useCondicoesPagamento()
  const formas = useFormasPagamento()
  const numeracao = useNumeracao(podeEditarPerfil && id === null)

  const consultas = [clientes, pessoas, catalogo, idiomas, parametros, condicoes, formas]
  const falhou =
    consultas.some((c) => c.isError) ||
    consultores.isError ||
    !!calendario.erro ||
    (id !== null && (orcamento.isError || temJob.isError))
  const pronto =
    consultas.every((c) => c.data !== undefined) &&
    consultores.data !== undefined &&
    calendario.pronto &&
    (id === null || (orcamento.data !== undefined && temJob.data !== undefined))

  const { refetch } = orcamento
  const recarregar = useCallback(
    async (novo: string) => {
      setId(novo)
      await refetch()
      setVersao((v) => v + 1)
    },
    [refetch],
  )

  // Montado uma vez por leitura dos cadastros: o cálculo e as ações do formulário dependem dele.
  const pessoaId = pessoa?.id ?? null
  const cad = useMemo<Omit<CadastrosDoFormulario, 'cliente'> | null>(() => {
    if (
      !clientes.data ||
      !catalogo.data ||
      !idiomas.data ||
      !parametros.data ||
      !calendario.calendario ||
      !condicoes.data ||
      !formas.data ||
      !consultores.data ||
      !pessoas.data
    )
      return null
    return {
      clientes: clientes.data,
      catalogo: catalogo.data,
      idiomas: idiomas.data,
      parametros: parametros.data,
      calendario: calendario.calendario,
      condicoes: condicoes.data,
      formas: formas.data,
      consultores: consultores.data,
      pessoas: pessoas.data as PessoaEquipe[],
      eu: pessoaId,
      hoje: hoje(),
    }
  }, [
    clientes.data,
    catalogo.data,
    idiomas.data,
    parametros.data,
    calendario.calendario,
    condicoes.data,
    formas.data,
    consultores.data,
    pessoas.data,
    pessoaId,
  ])

  let conteudo: ReactNode
  if (falhou) conteudo = <p className="erro">Não foi possível carregar o orçamento.</p>
  else if (!pronto || !cad) conteudo = <p className="nota">Carregando…</p>
  else if (id !== null && orcamento.data === null) conteudo = <p className="erro">Orçamento não encontrado.</p>
  else {
    return (
      <Formulario
        key={`${id ?? 'novo'}-${versao}`}
        orcamento={id === null ? null : (orcamento.data ?? null)}
        temJob={temJob.data ?? false}
        podeEditarPerfil={podeEditarPerfil}
        proximoNumero={
          numeracao.data
            ? proximoNumeroPrevisto(numeracao.data.ultimo.orcamento, numeracao.data.livres.orcamento)
            : null
        }
        cadastros={cad}
        aoFechar={aoFechar}
        aoRecarregar={recarregar}
      />
    )
  }
  return (
    <Janela aberta aoFechar={aoFechar} titulo={id === null ? 'Novo orçamento' : 'Orçamento'}>
      {conteudo}
    </Janela>
  )
}

interface FormularioProps {
  orcamento: OrcamentoGravavel | null
  temJob: boolean
  podeEditarPerfil: boolean
  proximoNumero: number | null
  cadastros: Omit<CadastrosDoFormulario, 'cliente'>
  aoFechar: () => void
  aoRecarregar: (id: string) => Promise<void>
}

function Formulario({
  orcamento,
  temJob,
  podeEditarPerfil,
  proximoNumero,
  cadastros: cad,
  aoFechar,
  aoRecarregar,
}: FormularioProps) {
  const { avisar } = useAviso()
  const raiz = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<EstadoDoFormulario>(() => estadoInicial(orcamento, cad))
  const atual = useRef(estado)
  const [emEdicao, setEmEdicao] = useState(orcamento === null)
  const [confirmarRecarga, setConfirmarRecarga] = useState(false)

  const podeEditar = podeEditarPerfil && !temJob
  const somenteLeitura = !podeEditar || !emEdicao

  const definirEstado = useCallback((e: EstadoDoFormulario) => {
    atual.current = e
    setEstado(e)
  }, [])

  const cliente = clienteDoEstado(estado, cad.clientes)
  const cadastros: CadastrosDoFormulario = useMemo(() => ({ ...cad, cliente }), [cad, cliente])

  const contextoDoCalculo = useCallback(
    (e: EstadoDoFormulario): ContextoDoCalculo => ({
      catalogo: cad.catalogo,
      parametros: cad.parametros.calculo,
      cliente: clienteDoEstado(e, cad.clientes),
      temJob,
    }),
    [cad, temJob],
  )
  const calculo = useMemo(() => calcularOrcamento(estado, contextoDoCalculo(estado)), [estado, contextoDoCalculo])

  const sugestaoManual = useMemo(() => {
    try {
      const itens = estado.orc.itens.map((it: ItemGravavel) => itemParaPrazo(it, cad.catalogo))
      return sugerirPrazo(itens, cad.parametros.prazo, cad.hoje, cad.calendario).tipo === 'manual_fornecedor'
    } catch {
      return false
    }
  }, [estado.orc.itens, cad])

  const mostrarTudo = somenteLeitura && estado.orc.id !== null
  const etapas = etapasVisiveis(estado, calculo.itens, cad.catalogo, { sugestaoManual, mostrarTudo })

  const alterar = useCallback(
    (acao: Acao) => {
      const ctx = { catalogo: cad.catalogo, novoId }
      const antes = atual.current
      const r = acao(antes, ctx)
      if (r.estado === antes) {
        if (r.aviso) avisar(r.aviso)
        return
      }
      const n = normalizar(r.estado, ctx, antes)
      definirEstado(n.estado)
      const aviso = n.aviso ?? r.aviso
      if (aviso) avisar(aviso)
    },
    [cad.catalogo, avisar, definirEstado],
  )
  const alterarItem = useCallback(
    (n: number, mudanca: Partial<ItemGravavel>) =>
      alterar((e) => ({
        estado: { ...e, orc: { ...e.orc, itens: e.orc.itens.map((it, i) => (i === n ? { ...it, ...mudanca } : it)) } },
        aviso: null,
      })),
    [alterar],
  )

  const registrarCampo = useCallback((campo: CampoDaFalta) => ({ 'data-campo': chaveDoCampo(campo) }), [])

  const [mensagem, setMensagem] = useState<string | null>(null)
  const mostrarFalta = useCallback((texto: string, campo: CampoDaFalta | null) => {
    setMensagem(texto)
    if (!campo || !raiz.current) return
    const chaves = [
      chaveDoCampo(campo),
      chaveDoCampo({ nome: campo.nome, item: campo.item }),
      ...(campo.item !== undefined ? [chaveDoCampo({ nome: 'origem', item: campo.item })] : []),
    ]
    for (const chave of chaves) {
      const alvo = raiz.current.querySelector<HTMLElement>(`[data-campo="${chave}"]`)
      if (!alvo) continue
      const foco = alvo.matches('input,select,textarea,button')
        ? alvo
        : alvo.querySelector<HTMLElement>('input,select,textarea,button')
      foco?.focus()
      foco?.scrollIntoView({ block: 'center' })
      return
    }
  }, [])

  const gravar = useGravarOrcamento({
    lerEstado: () => atual.current,
    definirEstado,
    contextoDoCalculo,
    clientes: cad.clientes,
    pessoaId: cad.eu,
    novoId,
    mostrarFalta,
    aoSalvar: aoFechar,
  })

  const rascunho = useRascunho(cad.eu, estado, !somenteLeitura)

  const { orc } = estado
  const numero = orc.numero ?? orc.numeroLegado
  const pasta =
    numero !== null && estado.clienteTexto.trim()
      ? nomeDaPasta({ numero, clienteNome: estado.clienteTexto.trim() })
      : null
  const statusNaTela = calculo.status === 'Aprovado' ? 'Em andamento' : calculo.status

  const titulo = (
    <span className="orc-titulo">
      {orcamento === null ? 'Novo orçamento' : `Orçamento ${numero ?? ''}`.trim()}
      {orcamento === null && (orc.numero !== null || proximoNumero !== null) && (
        <Etiqueta title={orc.numero === null ? 'Próximo número previsto' : undefined}>
          nº {orc.numero ?? proximoNumero}
        </Etiqueta>
      )}
      {orcamento !== null && <EtiquetaStatus status={statusNaTela} />}
      {orcamento === null && orc.id === null && podeEditar && (
        <Botao tamanho="pequeno" onClick={gravar.reservar} disabled={gravar.gravando}>
          Reservar número
        </Botao>
      )}
    </span>
  )

  const valor = {
    estado,
    alterar,
    alterarItem,
    calculo,
    cadastros,
    somenteLeitura,
    novoId,
    registrarCampo,
  }

  const blocos = orc.itens.flatMap((it, n) => (n > 0 && it.origemExtraDe ? [] : [n]))
  const erro = mensagem ?? gravar.erro

  return (
    <Janela aberta aoFechar={aoFechar} titulo={titulo}>
      <ProvedorDoFormulario valor={valor}>
        <div className="ficha orc" ref={raiz}>
          {pasta && (
            <p className="orc-pasta">
              Pasta: <b>{pasta}</b> · com a subpasta ORG para os arquivos do cliente{' '}
              <Botao
                tamanho="pequeno"
                onClick={async () => {
                  if (await copiarTexto(pasta)) avisar('Nome da pasta copiado')
                  else gravar.setPastaParaCopiar(pasta)
                }}
              >
                Copiar nome da pasta
              </Botao>
            </p>
          )}
          {gravar.pastaParaCopiar && (
            <p className="orc-pasta">
              Copie o nome da pasta:{' '}
              <input
                readOnly
                aria-label="Nome da pasta"
                value={gravar.pastaParaCopiar}
                onFocus={(e) => e.currentTarget.select()}
              />
            </p>
          )}

          {rascunho.oferta && podeEditar && (
            <div className="orc-faixa" role="status">
              <span>{textoDoRascunho(rascunho.oferta, orcamento === null)}</span>
              <span className="espaco" />
              <Botao tamanho="pequeno" onClick={rascunho.descartar}>
                Descartar
              </Botao>
              <Botao
                tamanho="pequeno"
                variante="primario"
                onClick={() => {
                  const r = rascunho.oferta
                  if (!r) return
                  setEmEdicao(true)
                  // O rascunho volta sobre o orçamento atual: id, número e a versão lida continuam os de agora.
                  definirEstado({
                    ...r.estado,
                    orc: {
                      ...r.estado.orc,
                      id: atual.current.orc.id,
                      numero: atual.current.orc.numero,
                      atualizadoEm: atual.current.orc.atualizadoEm,
                      marcos: atual.current.orc.marcos,
                    },
                  })
                }}
              >
                Recuperar
              </Botao>
            </div>
          )}

          {gravar.alteradoPorOutraPessoa && orc.id && (
            <div className="orc-faixa" role="alert">
              <span>{gravar.erro}</span>
              <span className="espaco" />
              <Botao
                tamanho="pequeno"
                variante={confirmarRecarga ? 'perigo' : 'neutro'}
                onClick={() => {
                  if (!confirmarRecarga) {
                    setConfirmarRecarga(true)
                    return
                  }
                  void aoRecarregar(orc.id as string)
                }}
              >
                {confirmarRecarga ? 'Confirmar: descartar minhas alterações' : 'Recarregar'}
              </Botao>
            </div>
          )}

          {orcamento !== null && somenteLeitura && podeEditar && (
            <p className="nota">
              Orçamento salvo. Para alterar, clique em <b>Editar orçamento</b>.
            </p>
          )}

          <fieldset className="ficha-campos" disabled={somenteLeitura}>
            <Cabecalho />
            {etapas.servicos && <SecaoServicos />}
            {etapas.blocos && blocos.map((n) => <BlocoDoItem key={orc.itens[n].id} n={n} />)}
            {etapas.prazo && <SecaoPrazo />}
            {etapas.valores && <SecaoValores />}
            {etapas.espera && (
              <p className="nota orc-espera">
                {etapas.espera.antes}
                <b>{etapas.espera.destaque}</b>
                {etapas.espera.depois}
              </p>
            )}
            <CampoAreaTexto
              rotulo="Observações para a execução"
              rows={3}
              value={orc.obs ?? ''}
              onChange={(e) => {
                const obs = e.target.value
                alterar((x) => ({ estado: { ...x, orc: { ...x.orc, obs } }, aviso: null }))
              }}
            />
            <CampoAreaTexto
              rotulo="Informações para o financeiro"
              rows={2}
              value={orc.obsFaturamento ?? ''}
              onChange={(e) => {
                const obsFaturamento = e.target.value
                alterar((x) => ({ estado: { ...x, orc: { ...x.orc, obsFaturamento } }, aviso: null }))
              }}
            />
          </fieldset>

          {erro && !gravar.alteradoPorOutraPessoa && (
            <p className="erro" role="alert">
              {erro}
            </p>
          )}

          <div className="ficha-acoes">
            {/* acoesDoRodape: "Enviado", "Arquivar", "Reabrir", "Descartar" (N-26) e e-mail/Word/PDF (N-18, N-34). */}
            <span className="espaco" />
            <Botao onClick={aoFechar}>Fechar</Botao>
            {podeEditar && somenteLeitura && (
              <Botao variante="primario" onClick={() => setEmEdicao(true)}>
                Editar orçamento
              </Botao>
            )}
            {podeEditar && !somenteLeitura && (
              <Botao
                variante="primario"
                disabled={gravar.gravando}
                onClick={() => {
                  setMensagem(null)
                  void gravar.salvar()
                }}
              >
                Salvar
              </Botao>
            )}
          </div>
        </div>
      </ProvedorDoFormulario>
    </Janela>
  )
}
