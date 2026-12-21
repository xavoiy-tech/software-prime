// Teste de concorrência das funções do orçamento (T-52) contra o BANCO DESCARTÁVEL do CI (T-187): npm run teste:concorrencia
// Sessões de verdade (logins de teste rls.*, os mesmos do teste de permissões; rode antes `npm run rls:preparar`
// se faltarem). GRAVA no banco descartável: gasta números de orçamento e cria um cliente e um fornecedor "T52 ...".
// No fim descarta os orçamentos e DESATIVA os cadastros (nunca apaga). Fora do CI de PR; é passo obrigatório de
// quem mexer em `pg_advisory_xact_lock`, `orcamento_travar`, numeração ou nas funções do orçamento (docs/13 §3).
// Só mostra falhas: em sucesso, uma linha.

import { conferirAmbiente } from '../rls/ambiente.mjs'
import { criarFabrica } from '../rls/clientes.mjs'

const amb = conferirAmbiente(process.env)
if (!amb.ok) {
  console.error(amb.motivo)
  process.exit(1)
}
const fabrica = criarFabrica(amb.valores)
const [com, coord] = await Promise.all([fabrica.entrar('comercial'), fabrica.entrar('coordenacao')])
if (com.erro || coord.erro) {
  console.error('Os logins de teste não entraram. Rode "npm run rls:preparar".')
  process.exit(1)
}
const comercial = com.cliente
const coordenacao = coord.cliente

const falhas = []
const confere = (condicao, mensagem) => {
  if (!condicao) falhas.push(mensagem)
}

const sufixo = Date.now()
const nomeCliente = `T52 Concorrencia ${sufixo}`
const nomeFornecedor = `T52 Fornecedor ${sufixo}`
let clienteId = null
let fornecedorId = null
let reservados = []

try {
  // 1. Cinco reservas ao mesmo tempo para o mesmo cliente novo: 5 números diferentes e seguidos, um só cliente
  const reservas = await Promise.all(
    Array.from({ length: 5 }, () =>
      comercial.rpc('reservar_numero_orcamento', {
        p_dados: { cliente_nome: nomeCliente, cliente_tipo: 'pj', solicitante_nome: 'Contato Conc' },
      }),
    ),
  )
  confere(
    reservas.every((r) => !r.error),
    `reservas com erro: ${JSON.stringify(reservas.map((r) => r.error?.message).filter(Boolean))}`,
  )
  reservados = reservas.map((r) => r.data).filter(Boolean)
  const numeros = reservados.map((d) => d.numero).sort((a, b) => a - b)
  confere(new Set(numeros).size === 5, `números repetidos: ${numeros}`)
  // Seguidos só quando não há número livre na fila (livres vêm antes da sequência).
  confere(
    numeros.every((n, i) => i === 0 || n > numeros[i - 1]),
    `números fora de ordem: ${numeros}`,
  )
  confere(new Set(reservados.map((d) => d.cliente_id)).size === 1, 'mais de um cliente criado para o mesmo nome')
  confere(reservados.filter((d) => d.cliente_criado).length === 1, 'o cliente novo não foi criado exatamente uma vez')
  clienteId = reservados[0]?.cliente_id ?? null
  if (clienteId) {
    const sols = await comercial.from('cliente_solicitantes').select('id').eq('cliente_id', clienteId)
    confere(sols.data?.length === 1, `solicitante duplicado (${sols.data?.length})`)
  }

  // 2. Três fornecedores novos ao mesmo tempo: um cadastro só
  const forn = await Promise.all(
    [1, 2, 3].map(() => comercial.rpc('criar_externo_pendente', { p_nome: nomeFornecedor, p_categoria: 'simples' })),
  )
  confere(
    forn.every((r) => !r.error),
    `fornecedores com erro: ${JSON.stringify(forn.map((r) => r.error?.message).filter(Boolean))}`,
  )
  confere(forn.filter((r) => r.data?.criado).length === 1, 'o fornecedor novo não foi criado exatamente uma vez')
  confere(new Set(forn.map((r) => r.data?.id)).size === 1, 'fornecedor duplicado')
  fornecedorId = forn.find((r) => r.data)?.data?.id ?? null

  // 3. Versão velha (PT409) e dois descartes ao mesmo tempo: um vence, o outro recusa
  const alvo = reservados[0]
  if (alvo) {
    const velho = await comercial.rpc('descartar_orcamento', {
      p_orcamento_id: alvo.id,
      p_atualizado_em_esperado: '2000-01-01T00:00:00Z',
    })
    confere(velho.error?.code === 'PT409', `versão velha deveria dar PT409 (deu ${velho.error?.code})`)
    const descartes = await Promise.all(
      [1, 2].map(() => comercial.rpc('descartar_orcamento', { p_orcamento_id: alvo.id })),
    )
    confere(
      descartes.filter((r) => !r.error).length === 1 && descartes.filter((r) => r.error).length === 1,
      `dois descartes simultâneos: esperava um sucesso e uma recusa (${JSON.stringify(descartes.map((r) => r.error?.message ?? 'ok'))})`,
    )
  }

  // 4. Acrescentar solicitante muda o atualizado_em do cliente (a janela aberta em outra tela recebe PT409)
  if (clienteId) {
    const antes = (await comercial.from('clientes').select('atualizado_em').eq('id', clienteId)).data?.[0]
    await new Promise((r) => setTimeout(r, 50))
    const s = await comercial.rpc('acrescentar_solicitante', { p_cliente_id: clienteId, p_nome: 'Outro Contato' })
    confere(!s.error, `acrescentar solicitante: ${s.error?.message}`)
    const depois = (await comercial.from('clientes').select('atualizado_em').eq('id', clienteId)).data?.[0]
    confere(antes && depois && antes.atualizado_em !== depois.atualizado_em, 'clientes.atualizado_em não mudou')
  }
} finally {
  // Limpeza: descarta o que criou e desativa os cadastros (nunca apaga).
  for (const d of reservados.slice(1)) await comercial.rpc('descartar_orcamento', { p_orcamento_id: d.id })
  if (clienteId) await comercial.from('clientes').update({ ativo: false }).eq('id', clienteId)
  if (fornecedorId) await coordenacao.from('pessoas').update({ ativo: false }).eq('id', fornecedorId)
}

if (falhas.length) {
  console.error(`teste:concorrencia falhou:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log('teste:concorrencia ok (banco descartável; orçamentos descartados e cadastros desativados)')
