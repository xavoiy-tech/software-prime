// Teste de concorrência de receber_documento_final (T-59) contra o BANCO DESCARTÁVEL do CI (T-187):
//   node --env-file=.env.homologacao scripts/testes-banco/concorrencia-documento-final.mjs
// Sessões de verdade (logins de teste rls.*; rode antes `npm run rls:preparar` se faltarem). GRAVA no
// banco descartável: gasta 3 números de orçamento e cria um cliente "T59 ...". No fim descarta ou arquiva os
// orçamentos e DESATIVA o cliente (nunca apaga). Roda no passo "Testar a concorrência" do CI (job banco).
// Só mostra falhas: em sucesso, uma linha com as contagens.

import { randomUUID } from 'node:crypto'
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
const resumo = (respostas) => JSON.stringify(respostas.map((r) => r.error?.code ?? 'ok'))

let clienteId = null
const criados = []

/** O envio de salvar_orcamento: um serviço, um arquivo; com ou sem a prévia (e a página prevista). */
function dados(ids, previa) {
  return {
    ...(ids.orcamento ? { id: ids.orcamento } : {}),
    cliente_id: clienteId,
    moeda: 'BRL',
    previa,
    urgencia_pct: '0.00',
    opcoes: [
      {
        id: ids.opcao,
        numero: 1,
        total_sistema: '100.00',
        prazo_manual: false,
        itens: [
          {
            id: ids.item,
            ordem: 0,
            servico: 'simples',
            idioma_origem: 'pt',
            palavras: 1000,
            dupla_direta: false,
            mesmo_arquivo_anterior: false,
            unidade: 'palavra',
            unidade_video: 'lauda',
            videos_duracao_seg: [],
            formatacao_todos_arquivos: true,
            formatacao_conferida: false,
            paginas_parciais: false,
            sem_taxa_arquivo: false,
            legenda: false,
            legenda_antes: false,
            destinos: [{ id: ids.destino, ordem: 0, idioma_destino: 'en', preco_unitario: '0.1000', cotacao: null }],
            arquivos: [{ id: ids.arquivo, ordem: 0, nome: 'documento.docx' }],
            extras: [],
            eventos: [],
            paginas_previstas: previa ? [{ id: ids.prevista, ordem: 0, descricao: 'Selo', paginas: 1 }] : [],
          },
        ],
      },
    ],
  }
}

async function novaPrevia() {
  const ids = {
    opcao: randomUUID(),
    item: randomUUID(),
    destino: randomUUID(),
    arquivo: randomUUID(),
    prevista: randomUUID(),
  }
  const r = await comercial.rpc('salvar_orcamento', { dados: dados(ids, true) })
  if (r.error) throw new Error(`não criou a prévia: ${r.error.message}`)
  ids.orcamento = r.data.id
  criados.push(ids.orcamento)
  return { ids, versao: r.data.atualizado_em }
}

const receber = (cliente, o) =>
  cliente.rpc('receber_documento_final', {
    p_orcamento_id: o.ids.orcamento,
    p_dados: dados(o.ids, false),
    p_valor_antes: 116,
    p_valor_novo: 100,
    p_atualizado_em_esperado: o.versao,
  })

try {
  const novo = await comercial.rpc('criar_cliente_pendente', { p_nome: `T59 Concorrencia ${Date.now()}`, p_tipo: 'pj' })
  if (novo.error) throw new Error(`não criou o cliente: ${novo.error.message}`)
  clienteId = novo.data.id

  // (a) receber × salvar do mesmo orçamento, com a mesma versão: um grava, o outro recebe PT409
  const a = await novaPrevia()
  const ra = await Promise.all([
    receber(comercial, a),
    coordenacao.rpc('salvar_orcamento', { dados: dados(a.ids, true), atualizado_em_esperado: a.versao }),
  ])
  confere(
    ra.filter((r) => !r.error).length === 1 && ra.filter((r) => r.error?.code === 'PT409').length === 1,
    `receber × salvar: esperava um sucesso e um PT409 (${resumo(ra)})`,
  )

  // (b) receber × marcar como enviado
  const b = await novaPrevia()
  const consultor = await comercial.rpc('pessoa_atual_id')
  const comConsultor = await comercial.rpc('salvar_orcamento', {
    dados: { ...dados(b.ids, true), consultor_id: consultor.data },
    atualizado_em_esperado: b.versao,
  })
  confere(!comConsultor.error, `preparar o envio: ${comConsultor.error?.message}`)
  b.versao = comConsultor.data?.atualizado_em ?? b.versao
  const rb = await Promise.all([
    receber(comercial, b),
    coordenacao.rpc('marcar_enviado', { p_orcamento_id: b.ids.orcamento, p_atualizado_em_esperado: b.versao }),
  ])
  confere(
    rb.filter((r) => !r.error).length === 1 && rb.filter((r) => r.error?.code === 'PT409').length === 1,
    `receber × enviado: esperava um sucesso e um PT409 (${resumo(rb)})`,
  )

  // (c) clique duplo em "Salvar": a segunda chamada ouve que já foi registrado
  const c = await novaPrevia()
  const rc = await Promise.all([receber(comercial, c), receber(comercial, c)])
  confere(
    rc.filter((r) => !r.error).length === 1 &&
      rc.filter((r) => r.error?.message === 'O documento final já foi registrado.').length === 1,
    `clique duplo: ${JSON.stringify(rc.map((r) => r.error?.message ?? 'ok'))}`,
  )
} finally {
  // Limpeza: descarta (ou arquiva, se ficou enviado) o que criou e desativa o cliente. Nunca apaga.
  for (const id of criados) {
    const d = await comercial.rpc('descartar_orcamento', { p_orcamento_id: id })
    if (d.error) await comercial.rpc('arquivar_orcamento', { p_orcamento_id: id, p_motivo: 'sem_resposta' })
  }
  if (clienteId) await comercial.from('clientes').update({ ativo: false }).eq('id', clienteId)
}

if (falhas.length) {
  console.error(`concorrência do documento final falhou:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log(
  'concorrência do documento final ok: (a) 1 gravou e 1 PT409; (b) 1 gravou e 1 PT409; (c) 1 gravou e 1 "já registrado"',
)
