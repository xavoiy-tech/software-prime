import { useMemo } from 'react'
import { type Coluna, Tabela } from '@/app/ui'
import { formatarDinheiro } from '@/domain/formato'
import { tabelasPorArquivo, taxasNaMoeda } from '@/domain/orcamento/valoresDaTela'
import type { ValorDoArquivo } from '@/domain/orcamento/valorPorArquivo'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

const COLUNAS: Coluna<ValorDoArquivo>[] = [
  { id: 'arquivo', titulo: 'Arquivo', celula: (a) => a.nome },
  { id: 'palavras', titulo: 'Palavras', numerica: true, celula: (a) => a.palavras.toLocaleString('pt-BR') },
  { id: 'traducao', titulo: 'Tradução', numerica: true, celula: (a) => formatarDinheiro(a.traducao, a.moeda) },
  { id: 'formatacao', titulo: 'Formatação', numerica: true, celula: (a) => formatarDinheiro(a.formatacao, a.moeda) },
  { id: 'total', titulo: 'Valor do arquivo', numerica: true, celula: (a) => formatarDinheiro(a.total, a.moeda) },
]

/** Valor de cada arquivo dos serviços elegíveis, com o total do serviço (V26). Só lê: as palavras são da seção de arquivos. */
export function TabelaPorArquivo() {
  const { estado, calculo, cadastros } = useFormularioOrcamento()
  const taxas = useMemo(
    () => taxasNaMoeda(cadastros.parametros.calculo.taxasArquivo, estado.orc.moeda),
    [cadastros.parametros.calculo.taxasArquivo, estado.orc.moeda],
  )
  const tabelas = tabelasPorArquivo(estado, calculo, cadastros.catalogo, taxas)
  if (!tabelas.length) return null

  return (
    <>
      {tabelas.map((t) => (
        <section key={t.n} className="orc-valores-item">
          <b className="orc-valor-rotulo">Valor por arquivo · {t.rotulo}</b>
          <Tabela
            colunas={COLUNAS}
            linhas={t.resultado.arquivos}
            chave={(a) => a.nome}
            vazio="Nenhum arquivo informado."
            empilhar={false}
          />
          <p className="nota">Total do serviço: {formatarDinheiro(t.resultado.totalDoServico, t.resultado.moeda)}</p>
          {t.aviso && <p className="aviso-texto">{t.aviso}</p>}
        </section>
      ))}
    </>
  )
}
