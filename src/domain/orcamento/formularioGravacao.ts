/**
 * Gravação a partir da tela (T-54, R27–R30). Protótipo `salvaPed` l. 1807–1823, `sync0` l. 996 (prazo de só
 * Interpretação), `reservaNum` l. 1720–1725; T-51 (clique duplo, itens 9–11 da revisão); T-52 (mensagens).
 *
 * - Antes de enviar, confere `faltaAoSalvar` (nenhum cadastro é criado com falta) e prepara os ids das opções
 *   novas UMA vez: o estado com esses ids é guardado pela tela e o reenvio (clique duplo) leva os mesmos, que é
 *   o que a proteção do banco espera.
 * - O envio nunca gera id.
 * - Erro de uma segunda gravação depois do sucesso não aparece (a tela guarda o primeiro sucesso).
 */

import type { ClienteCadastro } from '../clientes'
import type { CategoriaExterno } from '../externos'
import { prazoSoInterpretacao } from '../prazo-orcamento'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '../verComo'
import type { CalculoDoOrcamento } from './calculo'
import type { EstadoDoFormulario } from './formulario'
import { type DadosSalvarOrcamento, paraEnvio } from './gravacao'
import { gruposDasOpcoes } from './item'
import { limparPaginasPrevistasVazias } from './previa'
import { mensagemDeErroFuncaoOrcamento } from './transicoes'
import { type CampoDaFalta, type Falta, soInterpretacao } from './validacao'
import { categoriaDoServico, frasePessoaDaEquipe } from './valoresDaTela'

export const FRASE_JA_SALVO = 'Este orçamento já foi salvo (clique duplo ou outra aba). Feche e abra de novo.'
/** A frase de `receber_documento_final` quando alguém registrou antes (o banco a confere antes da versão). */
export const FRASE_DOCUMENTO_JA_REGISTRADO = 'O documento final já foi registrado.'

/** Quantas opções o envio terá: uma por grupo de etapas e idiomas com opções ativas (T-196), senão uma. */
export function quantidadeDeOpcoes(orc: EstadoDoFormulario['orc']): number {
  return orc.comOpcoes ? Math.max(1, gruposDasOpcoes(orc.itens, orc.opcoesPorServico).length) : 1
}

/**
 * R27, R28: confere a falta; aplica o prazo de "só Interpretação" (primeiro dia do evento, tipo data, hora de
 * início; a T-37 R15 manda gravar "data", decisão do gerente na T-57); completa os ids das opções com `novoId` (só os que faltam).
 */
export function prepararParaSalvar(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'faltaAoSalvar' | 'itens'> & { erro?: string | null },
  ctx: { novoId: () => string },
): { estado: EstadoDoFormulario; falta: Falta | { mensagem: string; campo: null } | null } {
  if (calculo.faltaAoSalvar) return { estado, falta: calculo.faltaAoSalvar }
  // Conta que falhou não grava total zero (a lista leria "A completar"): recusa com a frase do cálculo.
  if (calculo.erro) return { estado, falta: { mensagem: calculo.erro, campo: null } }
  let orc = estado.orc
  if (soInterpretacao(calculo.itens)) {
    const p = prazoSoInterpretacao(orc.itens.flatMap((it) => it.eventos))
    orc = { ...orc, prazoTipo: p ? 'data' : null, prazo: p?.prazo ?? null, prazoHora: p?.prazoHora ?? null }
  }
  const faltam = quantidadeDeOpcoes(orc) - orc.idsDasOpcoes.length
  if (faltam > 0) orc = { ...orc, idsDasOpcoes: [...orc.idsDasOpcoes, ...Array.from({ length: faltam }, ctx.novoId)] }
  return { estado: orc === estado.orc ? estado : { ...estado, orc }, falta: null }
}

/** O envio de `salvar_orcamento`, com o total calculado de cada opção. Os ids das opções já vêm preparados. */
export function envioDoFormulario(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'totaisPorOpcao'>,
): DadosSalvarOrcamento {
  // T-59 R4: linha de página prevista em branco não é gravada; sem a prévia, nenhuma é.
  return paraEnvio(limparPaginasPrevistasVazias(estado.orc), calculo.totaisPorOpcao, () => {
    throw new Error('id de opção não preparado')
  })
}

/** Cliente novo virou cliente pendente (R27): o orçamento passa a apontar para ele. */
export function comClienteCadastrado(estado: EstadoDoFormulario, clienteId: string): EstadoDoFormulario {
  return {
    ...estado,
    clienteTipoNovo: null,
    padroesDoClienteAplicados: estado.padroesDoClienteAplicados ?? clienteId,
    orc: { ...estado.orc, clienteId },
  }
}

/** Solicitante novo acrescentado ao cliente (R27). */
export function comSolicitanteCadastrado(estado: EstadoDoFormulario, solicitanteId: string): EstadoDoFormulario {
  return { ...estado, orc: { ...estado.orc, solicitanteId, solicitanteNome: null } }
}

/** Um fornecedor ou intérprete digitado sem cadastro: vira externo pendente antes de gravar (T-56, R27). */
export interface ExternoParaCriar {
  /** `destino`: o fornecedor da cotação de um destino; `interprete`: um intérprete de Interpretação. */
  onde: 'destino' | 'interprete'
  /** O id do destino ou do intérprete que recebe o cadastro. */
  id: string
  nome: string
  categoria: CategoriaExterno
  /** O par de idiomas do destino (só traduções com os dois idiomas); intérprete não tem par. */
  par: { origem: string; destino: string } | null
}

/** Os nomes de fornecedor e de intérprete digitados que ainda não têm cadastro, na ordem da tela. */
export function externosParaCriar(estado: EstadoDoFormulario): ExternoParaCriar[] {
  const lista: ExternoParaCriar[] = []
  for (const it of estado.orc.itens) {
    const categoria = categoriaDoServico(it.servico)
    for (const d of it.destinos) {
      const c = d.cotacao
      if (!c) continue
      if (it.servico === 'interpretacao') {
        for (const i of c.interpretes) {
          const nome = (i.pessoaNome ?? '').replace(/\s+/g, ' ').trim()
          if (!i.pessoaId && nome) lista.push({ onde: 'interprete', id: i.id, nome, categoria, par: null })
        }
        continue
      }
      const nome = (c.fornecedorNome ?? '').replace(/\s+/g, ' ').trim()
      if (c.fornecedorId || !nome) continue
      const par =
        it.idiomaOrigem && d.idioma && it.idiomaOrigem !== d.idioma
          ? { origem: it.idiomaOrigem, destino: d.idioma }
          : null
      lista.push({ onde: 'destino', id: d.id, nome, categoria, par })
    }
  }
  return lista
}

/**
 * Troca o nome digitado pelo id do cadastro criado (R27): o segundo envio (clique duplo, nova tentativa depois de uma
 * falha) já não tem nome para cadastrar e não cria o mesmo externo outra vez.
 */
export function comExternosCadastrados(
  estado: EstadoDoFormulario,
  cadastrados: {
    destinos?: readonly { id: string; fornecedorId: string }[]
    interpretes?: readonly { id: string; pessoaId: string }[]
  },
): EstadoDoFormulario {
  const destinos = new Map((cadastrados.destinos ?? []).map((x) => [x.id, x.fornecedorId]))
  const interpretes = new Map((cadastrados.interpretes ?? []).map((x) => [x.id, x.pessoaId]))
  if (!destinos.size && !interpretes.size) return estado
  const itens = estado.orc.itens.map((it) => ({
    ...it,
    destinos: it.destinos.map((d) => {
      const c = d.cotacao
      if (!c) return d
      const fornecedorId = destinos.get(d.id)
      return {
        ...d,
        cotacao: {
          ...c,
          ...(fornecedorId ? { fornecedorId, fornecedorNome: null } : {}),
          interpretes: c.interpretes.map((i) => {
            const pessoaId = interpretes.get(i.id)
            return pessoaId ? { ...i, pessoaId, pessoaNome: null } : i
          }),
        },
      }
    }),
  }))
  return { ...estado, orc: { ...estado.orc, itens } }
}

/** O que o cadastro de um externo devolve: o id e se a pessoa é externa (EXT) ou da equipe interna (INT). */
export interface ExternoCadastrado {
  id: string
  tipo?: 'EXT' | 'INT'
}

/**
 * V13: cadastra, um de cada vez, os fornecedores e intérpretes digitados sem cadastro. Cada id fica no estado na hora
 * (`aoMudar`), então uma nova tentativa (clique duplo, falha no meio) só cadastra o que ainda não tem id. Nome de
 * alguém da equipe interna é recusado com frase em português e o id dele não entra no estado (o banco não aceita
 * pessoa interna como fornecedor).
 */
export async function cadastrarExternosPendentes(
  estado: EstadoDoFormulario,
  criar: (x: ExternoParaCriar) => Promise<ExternoCadastrado>,
  aoMudar: (estado: EstadoDoFormulario) => void,
): Promise<{ estado: EstadoDoFormulario; cadastrados: number }> {
  let e = estado
  const novos = externosParaCriar(estado)
  for (const x of novos) {
    const criado = await criar(x)
    if (criado.tipo === 'INT') throw Object.assign(new Error(frasePessoaDaEquipe(x.nome)), { codigo: 'P0001' })
    e = comExternosCadastrados(
      e,
      x.onde === 'destino'
        ? { destinos: [{ id: x.id, fornecedorId: criado.id }] }
        : { interpretes: [{ id: x.id, pessoaId: criado.id }] },
    )
    aoMudar(e)
  }
  return { estado: e, cadastrados: novos.length }
}

/**
 * V24 (provisório, pergunta F5): a forma de pagamento do orçamento passa a ser a do cliente depois de salvar quando
 * é outra. Não vale para pessoa física, nem sem cliente cadastrado, nem sem forma escolhida. Devolve a forma a gravar.
 */
export function formaQueViraDoCliente(
  estado: EstadoDoFormulario,
  cliente: Pick<ClienteCadastro, 'id' | 'tipo' | 'formaPagamento'> | null,
): string | null {
  const forma = estado.orc.formaPagamento
  if (!forma || !cliente || cliente.tipo === 'pf') return null
  return forma === cliente.formaPagamento ? null : forma
}

function iguais(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every(
    (k) => Object.hasOwn(b, k) && iguais((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  )
}

/**
 * T-136: a tela tem algo que o banco ainda não tem? Compara o conteúdo com o último estado gravado (ou o aberto),
 * não a referência: mexer e desfazer, ou ajustes automáticos que não mudam nada, não pedem nova gravação.
 */
export function temAlteracaoNaoGravada(estado: EstadoDoFormulario, gravado: EstadoDoFormulario): boolean {
  return !iguais(estado, gravado)
}

/** Depois de salvar: id, número, `atualizado_em` e os ids das opções gravadas. */
export function aplicarGravacao(
  estado: EstadoDoFormulario,
  gravado: { id: string; numero: number | null; atualizadoEm: string },
  dados: Pick<DadosSalvarOrcamento, 'opcoes'>,
): EstadoDoFormulario {
  return {
    ...estado,
    orc: {
      ...estado.orc,
      id: gravado.id,
      numero: gravado.numero,
      atualizadoEm: gravado.atualizadoEm,
      idsDasOpcoes: dados.opcoes.map((o) => o.id),
    },
  }
}

/** R30: o número reservado entra no orçamento (cliente pendente criado lá dentro, solicitante já cadastrado). */
export function aplicarReserva(
  estado: EstadoDoFormulario,
  r: {
    id: string
    numero: number
    clienteId: string
    clienteNome: string
    solicitanteId: string | null
    atualizadoEm: string
  },
): EstadoDoFormulario {
  const comSolicitante = r.solicitanteId ? { solicitanteId: r.solicitanteId, solicitanteNome: null } : {}
  return {
    ...estado,
    clienteTexto: r.clienteNome,
    clienteTipoNovo: null,
    padroesDoClienteAplicados: estado.padroesDoClienteAplicados ?? r.clienteId,
    orc: {
      ...estado.orc,
      id: r.id,
      numero: r.numero,
      atualizadoEm: r.atualizadoEm,
      clienteId: r.clienteId,
      ...comSolicitante,
    },
  }
}

export interface ErroTraduzido {
  /** Nulo = não mostrar (segunda gravação de um clique duplo que já deu certo). */
  mensagem: string | null
  alteradoPorOutraPessoa: boolean
}

/**
 * R28, R29: texto do erro da gravação. Aceita o erro do banco (`code`) e o `ErroDoOrcamento` (`codigo`).
 * `jaGravado`: a tela já tem o sucesso desta gravação; qualquer erro que chegue depois é do clique duplo.
 */
export function traduzirErroDaGravacao(erro: unknown, jaGravado: boolean): ErroTraduzido {
  if (jaGravado) return { mensagem: null, alteradoPorOutraPessoa: false }
  if (ehBloqueioDoVerComo(erro)) return { mensagem: MENSAGEM_VER_COMO, alteradoPorOutraPessoa: false }
  const e = erro as { code?: string | null; codigo?: string | null; message?: string } | null
  const code = e?.code ?? e?.codigo ?? null
  const mensagem = e?.message ?? ''
  if (mensagem.includes('parte de outro orçamento') || mensagem.includes('já foi salvo'))
    return { mensagem: FRASE_JA_SALVO, alteradoPorOutraPessoa: false }
  // O `ErroDoOrcamento` traz `codigo`, não `code`: a tradução recebe os dois no mesmo formato.
  if (code === 'PT409')
    return { mensagem: mensagemDeErroFuncaoOrcamento({ code, message: mensagem }), alteradoPorOutraPessoa: true }
  // Registrado por outra pessoa: a tela oferece "Recarregar".
  if (mensagem === FRASE_DOCUMENTO_JA_REGISTRADO) return { mensagem, alteradoPorOutraPessoa: true }
  // `ErroDoOrcamento` já vem traduzido; o erro cru do banco passa pela tradução da T-52.
  if (e?.codigo !== undefined && e?.code === undefined)
    return { mensagem: mensagem || mensagemDeErroFuncaoOrcamento(null), alteradoPorOutraPessoa: false }
  return {
    mensagem: mensagemDeErroFuncaoOrcamento({ code: code ?? undefined, message: mensagem }),
    alteradoPorOutraPessoa: false,
  }
}

/** A frase de falta mostrada depois de um clique em "Salvar" ou em "Reservar número". */
export interface FaltaMostrada {
  mensagem: string
  origem: 'salvar' | 'reservar'
}

/**
 * A frase de falta continua embaixo do formulário só enquanto o problema existe: corrigido o campo (ou reservado o
 * número), ela some. Compara com o que falta agora para o mesmo botão.
 */
export function faltaAindaVale(
  f: FaltaMostrada,
  agora: {
    faltaAoSalvar: Falta | null
    erro: string | null
    faltaParaReservar: string | null
    /** A frase das parcelas combinadas incompletas (T-83 B5); só vale quando nada mais falta. */
    faltaDasParcelas?: string | null
  },
): boolean {
  if (f.origem === 'reservar') return agora.faltaParaReservar === f.mensagem
  return (agora.faltaAoSalvar?.mensagem ?? agora.erro ?? agora.faltaDasParcelas ?? null) === f.mensagem
}

/** Chave estável do campo de uma falta ("item:2:destino:1"), para a tela levar o foco. */
export function chaveDoCampo(campo: CampoDaFalta): string {
  const partes: (string | number)[] = campo.item !== undefined ? ['item', campo.item, campo.nome] : [campo.nome]
  if (campo.alvo !== undefined) partes.push(campo.alvo)
  if (campo.posicao !== undefined) partes.push('pos', campo.posicao)
  return partes.join(':')
}
