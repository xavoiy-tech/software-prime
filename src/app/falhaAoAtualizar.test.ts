import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Acessos } from './acessos/Acessos'
import { Clientes } from './clientes/Clientes'
import { JanelaCliente } from './clientes/JanelaCliente'
import { Configuracoes } from './configuracoes/Configuracoes'
import { Externos } from './externos/Externos'
import { JanelaExterno } from './externos/JanelaExterno'
import { NumeracaoOrcamentos } from './orcamentos/NumeracaoOrcamentos'

// T-131: com os dados já lidos, uma releitura que falha mantém a tela e o formulário; a tela de erro é só para quando
// os dados nunca chegaram. As telas são as reais; só as leituras do banco são simuladas.

const leitura = vi.hoisted(() => ({ falhou: false, comDados: true }))

vi.mock('@tanstack/react-query', () => {
  const dados: Record<string, unknown> = {
    configuracao_empresa: {
      cnpj: null,
      razaoSocial: null,
      chavePix: null,
      tipoChavePix: null,
      titularPix: null,
      precoApostila: null,
      precoReconhecimentoFirma: null,
      moedaPrecos: 'BRL',
      impostoPct: null,
    },
    numeracao: { ultimo: { orcamento: 1, job: 1 }, livres: { orcamento: [], job: [] }, maiorOrcamentoEmUso: 1 },
  }
  return {
    useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => {
      const chave = queryKey.find((k): k is string => typeof k === 'string' && k in dados)
      return {
        data: leitura.comDados ? (chave ? dados[chave] : []) : undefined,
        isError: leitura.falhou,
        isLoading: false,
      }
    },
    useMutation: () => ({ isPending: false }),
    useQueryClient: () => ({}),
  }
})
vi.mock('@/lib/supabase', () => ({ supabase: {}, usuarioParaEmail: () => '' }))
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ pessoa: { id: 'p1', nome: 'Teste', perfil: 'coordenacao' } }) }))
vi.mock('@/app/ui/Aviso', () => ({ useAviso: () => ({ avisar: () => {} }) }))

function desenhar<P extends object>(tela: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(tela, props))
}

const nada = () => {}
const TELAS: Array<[nome: string, desenho: () => string, formulario: string]> = [
  ['Clientes', () => desenhar(Clientes, {}), '+ Novo cliente'],
  ['janela do cliente', () => desenhar(JanelaCliente, { cliente: null, aoFechar: nada }), '<form'],
  ['Externos', () => desenhar(Externos, {}), '+ Novo executor externo'],
  ['janela do externo', () => desenhar(JanelaExterno, { externo: null, externos: [], aoFechar: nada }), '<form'],
  ['Configurações', () => desenhar(Configuracoes, {}), '<form'],
  ['Acessos', () => desenhar(Acessos, {}), 'Ninguém cadastrado.'],
  ['numeração', () => desenhar(NumeracaoOrcamentos, {}), '<input'],
]

describe.each(TELAS)('falha ao atualizar: %s', (_nome, desenho, formulario) => {
  beforeEach(() => {
    leitura.falhou = false
    leitura.comDados = true
  })

  it('leitura boa: mostra o formulário sem aviso', () => {
    const html = desenho()
    expect(html).toContain(formulario)
    expect(html).not.toContain('Não foi possível')
  })

  it('releitura que falha com os dados já lidos mantém o formulário e avisa', () => {
    leitura.falhou = true
    const html = desenho()
    expect(html).toContain(formulario)
    expect(html).toContain('Não foi possível atualizar')
  })

  it('falha sem nunca ter lido os dados mostra só a tela de erro', () => {
    leitura.falhou = true
    leitura.comDados = false
    const html = desenho()
    expect(html).not.toContain(formulario)
    expect(html).toContain('Não foi possível carregar')
  })
})
