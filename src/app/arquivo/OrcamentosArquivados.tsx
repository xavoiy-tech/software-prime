import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, type Coluna, Tabela, useAviso } from '@/app/ui'
import { LIMITE_DO_ARQUIVO, type OrcamentoArquivado } from '@/domain/arquivo'
import type { Perfil } from '@/domain/equipe'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { acoesDoOrcamento, ROTULO_DA_ACAO_DO_ORCAMENTO } from '@/domain/orcamento/transicoes'
import { reabrirOrcamento } from '@/lib/orcamentoFuncoes'

interface Props {
  orcamentos: OrcamentoArquivado[]
  /** `configuracao_empresa.sem_resposta_dias`. */
  semRespostaDias: number
  perfil: Perfil | null
  aoAbrir: (orcamentoId: string) => void
}

/**
 * Orçamentos arquivados (T-100). A linha abre a ficha; "Reabrir" (coordenação e comercial; o banco confere de novo)
 * devolve o orçamento para a aba Orçamentos.
 */
export function OrcamentosArquivados({ orcamentos, semRespostaDias, perfil, aoAbrir }: Props) {
  const { avisar } = useAviso()
  const queryClient = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const podeReabrir = acoesDoOrcamento('Arquivado', perfil).includes('reabrir')

  async function reabrir(o: OrcamentoArquivado) {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      await reabrirOrcamento(o.id, o.atualizadoEm)
      avisar(`${o.numero} voltou para Orçamentos`)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.')
    } finally {
      // Com sucesso ou não (outra pessoa pode ter mexido antes), relê; os botões esperam a lista nova.
      await queryClient.invalidateQueries({ queryKey: ['orcamentos'] })
      ocupado.current = false
      setGravando(false)
    }
  }

  const colunas: Coluna<OrcamentoArquivado>[] = [
    { id: 'numero', titulo: 'Nº', celula: (o) => <b>{o.numero}</b> },
    {
      id: 'cliente',
      titulo: 'Cliente',
      celula: (o) => (
        <>
          {o.clienteNome}
          {o.consultorNome && <span className="nota-celula linha-celula">{o.consultorNome}</span>}
        </>
      ),
    },
    { id: 'servico', titulo: 'Serviço', celula: (o) => o.servico || '—' },
    { id: 'enviado', titulo: 'Enviado em', celula: (o) => formatarData(o.enviadoEm) },
    { id: 'arquivado', titulo: 'Arquivado em', celula: (o) => formatarData(o.arquivadoEm) },
    { id: 'motivo', titulo: 'Motivo', celula: (o) => o.motivo },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (o) =>
        o.valores.map((v) => (
          <span key={v.opcao ?? 0} className="linha-celula">
            {v.opcao !== null && <span className="nota">Opção {v.opcao}: </span>}
            {v.valor === null ? '—' : formatarDinheiro(v.valor, o.moeda)}
          </span>
        )),
    },
    ...(podeReabrir
      ? [
          {
            id: 'acoes',
            titulo: '',
            celula: (o: OrcamentoArquivado) => (
              <Botao
                tamanho="pequeno"
                aria-label={`${ROTULO_DA_ACAO_DO_ORCAMENTO.reabrir} ${o.numero}`}
                disabled={gravando}
                onClick={() => void reabrir(o)}
              >
                {ROTULO_DA_ACAO_DO_ORCAMENTO.reabrir}
              </Botao>
            ),
          },
        ]
      : []),
  ]

  return (
    <>
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      {orcamentos.length > 0 && (
        <p className="nota">
          Orçamentos que o cliente recusou ou não respondeu. Orçamentos enviados há mais de {semRespostaDias} dias sem
          resposta aparecem marcados em Orçamentos para você arquivar.
        </p>
      )}
      <section className="card bloco">
        <Tabela
          colunas={colunas}
          linhas={orcamentos.slice(0, LIMITE_DO_ARQUIVO)}
          chave={(o) => o.id}
          aoClicarLinha={(o) => aoAbrir(o.id)}
          vazio="Nenhum orçamento arquivado."
        />
      </section>
    </>
  )
}
