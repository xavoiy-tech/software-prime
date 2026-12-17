import { useState } from 'react'
import { Navigate } from 'react-router'
import { Botao, type Coluna, Tabela, useAviso } from '@/app/ui'
import { type Conjunto, conjuntosDoPerfil, podeExportar, TITULO_DO_GRUPO } from '@/domain/exportacao'
import { useAuth } from '@/lib/auth'
import { baixarConjunto } from '@/lib/exportacao'
import { mensagemDaExportacao } from '@/lib/exportacaoLeitura'

/** Grupos na ordem da tela, só com os conjuntos que o perfil baixa. */
function gruposDaTela(conjuntos: readonly Conjunto[]): { titulo: string; conjuntos: Conjunto[] }[] {
  const grupos: { titulo: string; conjuntos: Conjunto[] }[] = []
  for (const c of conjuntos) {
    const titulo = TITULO_DO_GRUPO[c.grupo]
    const grupo = grupos.find((g) => g.titulo === titulo)
    if (grupo) grupo.conjuntos.push(c)
    else grupos.push({ titulo, conjuntos: [c] })
  }
  return grupos
}

/**
 * Exportar dados (T-103): um botão "Baixar" por conjunto, em planilha CSV que abre no Excel. Só coordenação e
 * financeiro (a RLS garante no banco: cada conjunto sai pelas mesmas leituras das telas, com as mesmas permissões).
 * Usa o perfil visto, para o "Ver como" mostrar o que aquela pessoa veria.
 */
export function ExportarDados() {
  const { pessoa } = useAuth()
  if (!pessoa || !podeExportar(pessoa.perfil)) return <Navigate to="/" replace />
  return <Tela conjuntos={conjuntosDoPerfil(pessoa.perfil)} />
}

function Tela({ conjuntos }: { conjuntos: Conjunto[] }) {
  const { avisar, avisarErro } = useAviso()
  const [baixando, setBaixando] = useState<string | null>(null)

  async function baixar(c: Conjunto) {
    setBaixando(c.id)
    try {
      const linhas = await baixarConjunto(c)
      avisar(`${c.nome}: ${linhas === 1 ? '1 linha baixada' : `${linhas} linhas baixadas`}`)
    } catch (erro) {
      avisarErro(`${c.nome}: ${mensagemDaExportacao(erro)}`)
    } finally {
      setBaixando(null)
    }
  }

  const colunas: Coluna<Conjunto>[] = [
    { id: 'nome', titulo: 'Planilha', celula: (c) => c.nome },
    { id: 'conteudo', titulo: 'O que traz', celula: (c) => c.descricao },
    {
      id: 'baixar',
      titulo: '',
      largura: '110px',
      celula: (c) => (
        <Botao tamanho="linha" disabled={baixando !== null} aria-label={`Baixar ${c.nome}`} onClick={() => baixar(c)}>
          {baixando === c.id ? 'Baixando…' : 'Baixar'}
        </Botao>
      ),
    },
  ]

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Exportar dados</h1>
      </div>
      {gruposDaTela(conjuntos).map((g) => (
        <section key={g.titulo} className="card bloco">
          <h3>{g.titulo}</h3>
          <Tabela
            colunas={colunas}
            linhas={g.conjuntos}
            chave={(c) => c.id}
            vazio="Nenhuma planilha."
            empilhar={false}
          />
        </section>
      ))}
    </>
  )
}
