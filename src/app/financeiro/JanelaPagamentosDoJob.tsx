import { useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import { Botao, type Coluna, Janela, Tabela } from '@/app/ui'
import { deNumericBanco } from '@/domain/dinheiro'
import { emVigor, podeEstornar } from '@/domain/estorno'
import { saldoDoJob } from '@/domain/financeiro'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { useAuth } from '@/lib/auth'
import { useFormasPagamento } from '@/lib/clientes'
import type { RecebimentoLido } from '@/lib/financeiro'
import { EstornoDoRecebimento } from './EstornoDoRecebimento'
import type { JobDaLista } from './useJobsDoReceber'

interface Props {
  job: JobDaLista
  recebimentos: readonly RecebimentoLido[]
  /** Número da nota ou fatura de cada nota em vigor, pelo código da nota. */
  numeroDaNota: (notaId: string | null) => string | null
  aoFechar: () => void
}

/**
 * Pagamentos de um job (T-87 R5, D3): o que o cliente já pagou, com quem estorna (coordenação e financeiro) e o motivo
 * de cada estorno. A janela "Financeiro do job" (T-88 C) reaproveita o estorno (`EstornoDoRecebimento`).
 */
export function JanelaPagamentosDoJob({ job, recebimentos, numeroDaNota, aoFechar }: Props) {
  const { pessoa } = useAuth()
  const formas = useFormasPagamento()
  const [estornando, setEstornando] = useState<RecebimentoLido | null>(null)
  const pode = podeEstornar(pessoa?.perfil ?? null)
  const nomeDaForma = new Map((formas.data ?? []).map((f) => [f.codigo, f.nome]))
  const valorDe = (r: RecebimentoLido) => deNumericBanco(r.valor, 2) ?? 0

  const colunas: Coluna<RecebimentoLido>[] = [
    { id: 'data', titulo: 'Data', celula: (r) => formatarData(r.data) },
    { id: 'forma', titulo: 'Forma', celula: (r) => nomeDaForma.get(r.forma_pagamento) ?? r.forma_pagamento },
    { id: 'nota', titulo: 'Nota/fatura', celula: (r) => numeroDaNota(r.documento_fiscal_id) ?? '—' },
    { id: 'valor', titulo: 'Valor', numerica: true, celula: (r) => formatarDinheiro(valorDe(r), 'BRL') },
    {
      id: 'situacao',
      titulo: '',
      celula: (r) =>
        emVigor({ estornadoEm: r.estornado_em }) ? (
          pode && (
            <Botao tamanho="linha" onClick={() => setEstornando(r)}>
              Estornar
            </Botao>
          )
        ) : (
          <span className="nota-celula">estornado{r.motivo_estorno ? `: ${r.motivo_estorno}` : ''}</span>
        ),
    },
  ]

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Pagamentos do job">
      <div className="ficha-campos">
        <p className="nota">
          {job.rotulo} · {job.clienteNome}
        </p>
        <div className="grade-form">
          <Campo rotulo="Valor do job">{formatarDinheiro(job.total.centavos, 'BRL')}</Campo>
          <Campo rotulo="Saldo">{formatarDinheiro(saldoDoJob(job), 'BRL')}</Campo>
        </div>
        <Tabela colunas={colunas} linhas={[...recebimentos]} chave={(r) => r.id} vazio="Nenhum pagamento registrado." />
        {estornando && (
          <EstornoDoRecebimento
            recebimento={{ id: estornando.id, data: estornando.data, valor: valorDe(estornando) }}
            aoCancelar={() => setEstornando(null)}
            aoEstornar={() => setEstornando(null)}
          />
        )}
      </div>
    </Janela>
  )
}
