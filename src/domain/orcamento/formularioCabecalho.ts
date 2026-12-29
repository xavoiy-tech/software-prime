/**
 * Cabeçalho do formulário do orçamento (T-54, R4–R10, R12, R30).
 * Protótipo: handler do cliente l. 1885 (`cliPorNome`, `_cliAplic`, `atendDe` l. 406), `defConsultor`/`defCons`
 * l. 402–403, `defCoord` l. 407, `pedForm` l. 942 (resposta da pergunta no orçamento salvo), `reservaNum` l. 1720.
 *
 * Nada ligado a nome de pessoa (regra 10): consultor e coordenador saem do perfil e da ordem da equipe.
 */

import { atendentePadrao, type ClienteCadastro } from '../clientes'
import type { DataISO } from '../diasUteis'
import { ordenarEquipe, type PessoaEquipe } from '../equipe'
import type { EstadoDoFormulario } from './formulario'
import { novoOrcamento, type OrcamentoGravavel } from './gravacao'
import { chaveDeNome } from './transicoes'
import type { TipoCliente } from './validacao'

export interface CadastrosDoCabecalho {
  clientes: readonly ClienteCadastro[]
  /** Consultores (`consultoresDeClientes`: internas, ativas, comercial ou coordenação). */
  consultores: readonly PessoaEquipe[]
  /** Id da pessoa logada (nulo sem cadastro). */
  eu: string | null
  /** Todas as pessoas (para o coordenador padrão). */
  pessoas: readonly PessoaEquipe[]
  hoje: DataISO
}

/** R6: a própria pessoa, se é consultora; senão a primeira de perfil comercial; nenhuma = nulo. */
export function consultorPadrao(consultores: readonly PessoaEquipe[], eu: string | null): string | null {
  if (eu && consultores.some((p) => p.id === eu)) return eu
  return atendentePadrao(consultores)
}

/** R7: a primeira pessoa interna ativa de perfil coordenação, em ordem de nº e nome (pergunta G1, provisório). */
export function coordenadorPadrao(pessoas: readonly PessoaEquipe[]): string | null {
  return ordenarEquipe(pessoas.filter((p) => p.tipo === 'INT' && p.ativo && p.perfil === 'coordenacao'))[0]?.id ?? null
}

/** R4: o cliente ativo com o mesmo nome (sem diferença de maiúscula e espaços; acento diferente é outro nome). */
export function clientePeloTexto(clientes: readonly ClienteCadastro[], texto: string): ClienteCadastro | null {
  const chave = chaveDeNome(texto)
  if (!chave) return null
  return clientes.find((c) => c.ativo && chaveDeNome(c.nome) === chave) ?? null
}

/** O cliente do orçamento: o cadastrado pelo id (mesmo desativado) ou nulo. */
export function clienteDoEstado(
  estado: EstadoDoFormulario,
  clientes: readonly ClienteCadastro[],
): ClienteCadastro | null {
  return estado.orc.clienteId ? (clientes.find((c) => c.id === estado.orc.clienteId) ?? null) : null
}

/**
 * Tipo do cliente: o do cadastro ou o escolhido para o cliente novo. Nulo: cliente novo ainda sem tipo, ou cliente
 * cadastrado sem tipo (T-126, tratado como empresa: ver `pedeSolicitante` e `tipoParaPrecoPadrao`).
 */
export function tipoDoCliente(estado: EstadoDoFormulario, clientes: readonly ClienteCadastro[]): TipoCliente | null {
  return clienteDoEstado(estado, clientes)?.tipo ?? (estado.orc.clienteId ? null : estado.clienteTipoNovo)
}

/** Cliente cadastrado sem tipo (T-126): o campo Tipo fica em branco, sem ser obrigatório. */
export function clienteCadastradoSemTipo(estado: EstadoDoFormulario, clientes: readonly ClienteCadastro[]): boolean {
  return clienteDoEstado(estado, clientes)?.tipo === null
}

/**
 * Tipo que a tabela de preços padrão usa (T-123): o do cadastro ou o escolhido para o cliente novo. O cliente
 * cadastrado sem tipo usa a tabela de empresa (T-126, pergunta 7); o cliente novo ainda sem tipo continua sem
 * sugestão do padrão.
 */
export function tipoParaPrecoPadrao(
  estado: EstadoDoFormulario,
  clientes: readonly ClienteCadastro[],
): TipoCliente | null {
  const cliente = clienteDoEstado(estado, clientes)
  if (cliente) return cliente.tipo ?? 'pj'
  return tipoDoCliente(estado, clientes)
}

/**
 * R5: o campo Solicitante aparece para empresa e para o cliente cadastrado sem tipo (T-126, como empresa); não para
 * pessoa física nem para o cliente novo enquanto o tipo não foi escolhido.
 */
export function pedeSolicitante(estado: EstadoDoFormulario, clientes: readonly ClienteCadastro[]): boolean {
  const tipo = tipoDoCliente(estado, clientes)
  if (tipo === 'pf') return false
  return tipo !== null || clienteDoEstado(estado, clientes) !== null
}

/** R5: o solicitante digitado é um do cadastro do cliente, um nome novo ou nenhum (pessoa física ou vazio). */
export function solicitanteDoTexto(
  cliente: Pick<ClienteCadastro, 'tipo' | 'solicitantes'> | null,
  texto: string,
  tipo: TipoCliente | null = cliente?.tipo ?? null,
): { id: string } | { novo: string } | null {
  if (tipo === 'pf') return null
  const nome = texto.replace(/\s+/g, ' ').trim()
  if (!nome) return null
  const achado = cliente?.solicitantes.find((s) => s.id && chaveDeNome(s.nome) === chaveDeNome(nome))
  return achado?.id ? { id: achado.id } : { novo: nome }
}

/** Grava no orçamento o solicitante que corresponde ao texto e ao cliente atuais. */
function aplicarSolicitante(estado: EstadoDoFormulario, clientes: readonly ClienteCadastro[]): EstadoDoFormulario {
  const s = solicitanteDoTexto(
    clienteDoEstado(estado, clientes),
    estado.solicitanteTexto,
    tipoDoCliente(estado, clientes),
  )
  const solicitanteId = s && 'id' in s ? s.id : null
  const solicitanteNome = s && 'novo' in s ? s.novo : null
  if (estado.orc.solicitanteId === solicitanteId && estado.orc.solicitanteNome === solicitanteNome) return estado
  return { ...estado, orc: { ...estado.orc, solicitanteId, solicitanteNome } }
}

/**
 * R10: o que o cliente traz para o orçamento novo (moeda, urgência, B.V., condição, documento fiscal, forma).
 * Tudo em reais (T-140): o orçamento novo é sempre em R$.
 */
export function padroesDoCliente(
  cliente: ClienteCadastro,
): Pick<
  OrcamentoGravavel,
  | 'moeda'
  | 'urgenciaPct'
  | 'bvTipo'
  | 'bvValor'
  | 'condicaoPagamento'
  | 'condicaoDias'
  | 'condicaoTexto'
  | 'documentoFiscal'
  | 'formaPagamento'
> {
  const temBv = cliente.bvValor !== null && cliente.bvValor > 0
  return {
    moeda: 'BRL',
    urgenciaPct: cliente.urgenciaPct,
    bvTipo: temBv ? cliente.bvTipo : 'pct',
    bvValor: temBv ? cliente.bvValor : null,
    condicaoPagamento: cliente.condicaoPagamento,
    condicaoDias: cliente.condicaoDias,
    condicaoTexto: cliente.condicaoTexto,
    documentoFiscal: cliente.documentoFiscal,
    formaPagamento: cliente.formaPagamento,
  }
}

/** No orçamento novo, os padrões do cliente e o "Atendido por" dele (se for consultor) entram uma vez por cliente. */
function aplicarPadroesDoCliente(
  e: EstadoDoFormulario,
  clientes: readonly ClienteCadastro[],
  consultores: readonly Pick<PessoaEquipe, 'id'>[],
): EstadoDoFormulario {
  const cliente = clienteDoEstado(e, clientes)
  if (!cliente || e.orc.id !== null || e.padroesDoClienteAplicados === cliente.id) return e
  const atendente = cliente.atendenteId && consultores.some((p) => p.id === cliente.atendenteId)
  return {
    ...e,
    padroesDoClienteAplicados: cliente.id,
    orc: {
      ...e.orc,
      ...padroesDoCliente(cliente),
      ...(atendente ? { consultorId: cliente.atendenteId } : {}),
    },
  }
}

/**
 * R4, R5, R6, R10: troca o cliente pelo texto digitado (ou pelo escolhido na lista). Cliente cadastrado trava o
 * tipo. Ao passar para outro cliente cadastrado, o solicitante digitado só continua se for do cadastro dele (não
 * vira solicitante novo do cliente corrigido). Os padrões do cliente entram só quando a pessoa escolhe da lista;
 * na digitação, só ao sair do campo (`confirmarCliente`): passar por "Acme" ao digitar "Acme do Brasil" não traz
 * os padrões da Acme (protótipo: evento `change`, l. 1869/1885).
 */
export function escolherCliente(
  estado: EstadoDoFormulario,
  texto: string,
  idEscolhido: string | null,
  clientes: readonly ClienteCadastro[],
  consultores: readonly Pick<PessoaEquipe, 'id'>[] = [],
): EstadoDoFormulario {
  const cliente = idEscolhido ? (clientes.find((c) => c.id === idEscolhido) ?? null) : clientePeloTexto(clientes, texto)
  const outroCliente = cliente !== null && cliente.id !== estado.orc.clienteId
  const solicitanteFica =
    !outroCliente ||
    cliente.solicitantes.some((s) => s.id && chaveDeNome(s.nome) === chaveDeNome(estado.solicitanteTexto))
  let e: EstadoDoFormulario = {
    ...estado,
    clienteTexto: texto,
    clienteTipoNovo: cliente ? null : estado.clienteTipoNovo,
    solicitanteTexto: solicitanteFica ? estado.solicitanteTexto : '',
    // Provisório P-52: outro cliente apaga as parcelas combinadas (o cadastro dele pode ter outra condição).
    orc: { ...estado.orc, clienteId: cliente?.id ?? null, ...(outroCliente ? { parcelas: [] } : {}) },
  }
  if (idEscolhido) e = aplicarPadroesDoCliente(e, clientes, consultores)
  return aplicarSolicitante(e, clientes)
}

/** Ao sair do campo Cliente: com o nome igual a um cadastrado, os padrões dele entram (R10, uma vez por cliente). */
export function confirmarCliente(
  estado: EstadoDoFormulario,
  clientes: readonly ClienteCadastro[],
  consultores: readonly Pick<PessoaEquipe, 'id'>[] = [],
): EstadoDoFormulario {
  return aplicarPadroesDoCliente(estado, clientes, consultores)
}

/** Tipo do cliente novo (R4); com cliente cadastrado não muda nada. */
export function escolherTipoDoClienteNovo(
  estado: EstadoDoFormulario,
  tipo: TipoCliente | null,
  clientes: readonly ClienteCadastro[],
): EstadoDoFormulario {
  if (estado.orc.clienteId) return estado
  // Provisório P-52: mudar o tipo do cliente novo apaga as parcelas combinadas (pessoa física não tem parcelas).
  return aplicarSolicitante(
    {
      ...estado,
      clienteTipoNovo: tipo,
      orc: estado.orc.parcelas.length ? { ...estado.orc, parcelas: [] } : estado.orc,
    },
    clientes,
  )
}

/**
 * T-190: o orçamento aberto acompanha o tipo recém-gravado no cadastro (`clientes` já relido). Pessoa física tira o
 * solicitante e as parcelas; pessoa jurídica não muda nada (cliente sem tipo já valia como empresa). Se o cliente do
 * orçamento não é pessoa física no cadastro (a gravação falhou ou o cliente foi trocado), nada muda.
 */
export function informarTipoDoCliente(
  estado: EstadoDoFormulario,
  tipo: TipoCliente,
  clientes: readonly ClienteCadastro[],
): EstadoDoFormulario {
  if (tipo !== 'pf' || clienteDoEstado(estado, clientes)?.tipo !== 'pf') return estado
  const { orc } = estado
  if (!estado.solicitanteTexto && !orc.solicitanteId && !orc.solicitanteNome && !orc.parcelas.length) return estado
  return {
    ...estado,
    solicitanteTexto: '',
    orc: { ...orc, solicitanteId: null, solicitanteNome: null, parcelas: [] },
  }
}

/** T-190: o que o orçamento tem e pessoa física não guarda. */
export interface SaidaDePessoaFisica {
  /** Nome do solicitante que sai ('' = sem nome conhecido); nulo = nenhum sai. */
  solicitante: string | null
  /** Quantas parcelas com valores combinados saem (0 = nenhuma). */
  parcelas: number
}

function solicitanteDoEstado({ orc, solicitanteTexto }: EstadoDoFormulario): string | null {
  const nome = solicitanteTexto.trim() || orc.solicitanteNome || ''
  return orc.solicitanteId || nome ? nome : null
}

function saida(solicitante: string | null, parcelas: number): SaidaDePessoaFisica | null {
  return solicitante === null && parcelas === 0 ? null : { solicitante, parcelas }
}

/** T-190: o que sai do orçamento aberto se o cliente for marcado como pessoa física (nulo = nada). */
export function oQueSaiSeForPessoaFisica(estado: EstadoDoFormulario): SaidaDePessoaFisica | null {
  return saida(solicitanteDoEstado(estado), estado.orc.parcelas.length)
}

/**
 * T-190: o que deixa de existir ao salvar um orçamento de pessoa física, para a tela pedir confirmação. `antes` = o
 * que há gravado e o que está na tela; `aEnviar` = o que o "Salvar" vai gravar. Nulo = nada sai.
 */
export function oQueSaiAoSalvar(
  antes: readonly EstadoDoFormulario[],
  aEnviar: EstadoDoFormulario,
  clientes: readonly ClienteCadastro[],
): SaidaDePessoaFisica | null {
  if (tipoDoCliente(aEnviar, clientes) !== 'pf') return null
  const solicitante =
    aEnviar.orc.solicitanteId || aEnviar.orc.solicitanteNome
      ? null
      : (antes.map(solicitanteDoEstado).find((s) => s !== null) ?? null)
  // "Recebi o documento final" não mexe nas parcelas gravadas.
  const parcelas =
    aEnviar.documentoFinal || aEnviar.orc.parcelas.length
      ? 0
      : (antes.find((e) => e.orc.parcelas.length)?.orc.parcelas.length ?? 0)
  return saida(solicitante, parcelas)
}

/** T-190: a frase do que sai, para a confirmação. */
export function textoDoQueSai({ solicitante, parcelas }: SaidaDePessoaFisica): string {
  const partes = [
    solicitante === null ? '' : solicitante ? `o solicitante (${solicitante})` : 'o solicitante',
    parcelas ? `as ${parcelas} parcelas com valores combinados` : '',
  ]
  return partes.filter(Boolean).join(' e ')
}

/** Texto do campo Solicitante (R5). */
export function escolherSolicitante(
  estado: EstadoDoFormulario,
  texto: string,
  clientes: readonly ClienteCadastro[],
): EstadoDoFormulario {
  return aplicarSolicitante({ ...estado, solicitanteTexto: texto }, clientes)
}

/** R30: o que falta para reservar o número. */
export function faltaParaReservar(estado: EstadoDoFormulario, clientes: readonly ClienteCadastro[]): string | null {
  if (!estado.clienteTexto.trim()) return 'Informe o cliente para reservar o número'
  if (!estado.orc.clienteId && !tipoDoCliente(estado, clientes))
    return 'Escolha o cliente da lista ou cadastre como cliente novo (pessoa física ou jurídica)'
  return null
}

/**
 * Estado ao abrir. Novo: orçamento vazio criado hoje, com o consultor e o coordenador padrão. Salvo: os textos
 * a partir do cadastro; a pergunta nula (orçamento importado) vira "Não" com mais de um bloco, senão "Sim".
 */
export function estadoInicial(orc: OrcamentoGravavel | null, cad: CadastrosDoCabecalho): EstadoDoFormulario {
  if (!orc) {
    return {
      orc: {
        ...novoOrcamento(),
        recebidoEm: cad.hoje,
        consultorId: consultorPadrao(cad.consultores, cad.eu),
        coordenadorId: coordenadorPadrao(cad.pessoas),
      },
      clienteTexto: '',
      clienteTipoNovo: null,
      solicitanteTexto: '',
      padroesDoClienteAplicados: null,
      documentoFinal: null,
    }
  }
  const cliente = orc.clienteId ? (cad.clientes.find((c) => c.id === orc.clienteId) ?? null) : null
  const solicitante =
    orc.solicitanteNome ?? cliente?.solicitantes.find((s) => s.id && s.id === orc.solicitanteId)?.nome ?? ''
  const blocos = orc.itens.filter((it, i) => !(i > 0 && it.origemExtraDe)).length
  return {
    orc: { ...orc, mesmoServicoEPar: orc.mesmoServicoEPar ?? blocos <= 1 },
    clienteTexto: cliente?.nome ?? '',
    clienteTipoNovo: null,
    solicitanteTexto: solicitante,
    padroesDoClienteAplicados: orc.clienteId,
    documentoFinal: null,
  }
}
