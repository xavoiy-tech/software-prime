// Exportar dados (T-103) contra a HOMOLOGAÇÃO: cada conjunto que o perfil baixa precisa ser lido sem erro pelas MESMAS
// consultas da tela (confere colunas, ligações entre tabelas e permissões), e o arquivo sai com o cabeçalho certo.
// "Etapas e partes dos jobs" é só da coordenação por decisão da T-125; enquanto o corte no banco (parte D) não entra, a
// exclusão é da lista de conjuntos (src/domain/exportacao.ts) e da função registrar_exportacao, não da leitura.
// Só leitura; o registro do download (função registrar_exportacao) é conferido em funcoes.mjs e em testes-banco.
// Nunca roda no `npm run verify` (precisa de rede e de senha): por isso a extensão `.rls.mjs`.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { conjuntosDoPerfil } from '../../src/domain/exportacao'
import { gerarCsvDoConjunto } from '../../src/lib/exportacaoLeitura'
import { conferirAmbiente } from './ambiente.mjs'
import { criarFabrica } from './clientes.mjs'

const ambiente = conferirAmbiente(process.env)
const clientes = {}
let fabrica = null

beforeAll(async () => {
  if (!ambiente.ok) throw new Error(ambiente.motivo)
  fabrica = criarFabrica(ambiente.valores)
  for (const perfil of ['coordenacao', 'financeiro']) {
    const e = await fabrica.entrar(perfil)
    if (e.erro) throw new Error(`O login de teste do perfil ${perfil} não entrou (${e.erro}).`)
    clientes[perfil] = e.cliente
  }
}, 60000)

afterAll(async () => {
  if (fabrica) await fabrica.encerrar()
}, 60000)

for (const perfil of ['coordenacao', 'financeiro']) {
  describe(`exportação lida como ${perfil}`, () => {
    for (const conjunto of conjuntosDoPerfil(perfil)) {
      it(`${conjunto.id}: lê todas as páginas e monta o arquivo`, async () => {
        const { csv, linhas } = await gerarCsvDoConjunto(clientes[perfil], conjunto)
        const cabecalho = conjunto.colunas.map((c) => c.titulo).join(';')
        expect(csv.startsWith(`\uFEFF${cabecalho}\r\n`)).toBe(true)
        expect(csv.split('\r\n')).toHaveLength(linhas + 2)
      })
    }
  })
}

// A situação do orçamento usa os rótulos da tela (a mesma conta da lista de Orçamentos).
describe('situação dos orçamentos', () => {
  it('só traz rótulos da tela e quase nenhum "Conferir"', async () => {
    const conjunto = conjuntosDoPerfil('coordenacao').find((c) => c.id === 'orcamentos')
    const { csv, linhas } = await gerarCsvDoConjunto(clientes.coordenacao, conjunto)
    const cabecalho = csv.split('\r\n')[0].replace('\uFEFF', '').split(';')
    const coluna = cabecalho.indexOf('Situação')
    const situacoes = new Set(
      csv
        .split('\r\n')
        .slice(1, -1)
        .map((linha) => linha.split(';')[coluna]),
    )
    const permitidas = new Set([
      'A completar',
      'Pronto para envio',
      'Aguardando aprovação',
      'Aguardando informação do fornecedor',
      'Aprovado',
      'Arquivado',
      'Conferir',
    ])
    expect(linhas).toBeGreaterThan(0)
    for (const s of situacoes) expect(permitidas.has(s), `situação "${s}"`).toBe(true)
    expect(situacoes.has('Em preparação')).toBe(false)
  })
})
