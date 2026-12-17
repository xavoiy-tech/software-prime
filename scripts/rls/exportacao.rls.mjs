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
