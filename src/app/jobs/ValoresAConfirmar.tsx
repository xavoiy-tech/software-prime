import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { BotaoConfirmado } from '@/app/orcamentos/FaixaDaMudanca'
import { Botao, useAviso } from '@/app/ui'
import { tituloDoServicoDoJob } from '@/domain/job/mudanca'
import { pedidoComProposta } from '@/domain/job/mudancaNoFormulario'
import { situacaoDoValorPendente, textoDaPendencia, type ValorPendente } from '@/domain/job/valorNovoDoFornecedor'
import type { OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { CHAVE_MUDANCA_DO_PEDIDO, confirmarValorDoFornecedor } from '@/lib/mudancaDoJob'
import { useOrcamento } from '@/lib/orcamentos'

interface Props {
  pendencias: readonly ValorPendente[]
  orcamentoId: string
  itensDoJob: readonly string[]
  /** O envio guardado em "Mudar o pedido"; nulo sem ele. */
  proposta: unknown
  nomes: ReadonlyMap<string, string>
  /** "O valor continua o mesmo": coordenação e comercial, também depois de liberado. */
  podeConfirmar: boolean
  /** "Informar valor novo": abre "Mudar o pedido"; ausente quando o pedido não muda mais. */
  aoInformar?: () => void
  desligado: boolean
}

/** Os valores do fornecedor a confirmar, no bloco "Mudança no pedido" (T-196, D8). Regras: `valorNovoDoFornecedor.ts`. */
export function ValoresAConfirmar(p: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const orcamento = useOrcamento(p.orcamentoId)
  const idiomas = useCatalogoDeIdiomas()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const pedido = orcamento.data ?? null

  let proposta: OrcamentoGravavel | null = null
  try {
    proposta = pedido && p.proposta ? pedidoComProposta(pedido, p.proposta) : null
  } catch {
    proposta = null
  }

  function onde(destinoId: string) {
    const doJob = pedido?.itens.filter((i) => p.itensDoJob.includes(i.id)) ?? []
    const posicao = doJob.findIndex((i) => i.destinos.some((d) => d.id === destinoId))
    const item = doJob[posicao]
    const destino = item?.destinos.find((d) => d.id === destinoId)
    if (!item || !destino) return { fornecedor: null, rotulo: null }
    return {
      fornecedor: p.nomes.get(destino.cotacao?.fornecedorId ?? '') ?? null,
      rotulo: idiomas.data
        ? tituloDoServicoDoJob({
            item: { ...item, destinos: [destino] },
            posicao,
            total: doJob.length,
            catalogo: idiomas.data,
          })
        : null,
    }
  }

  async function confirmar(id: string) {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      await confirmarValorDoFornecedor(id)
      avisar('Valor do fornecedor confirmado')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível confirmar. Tente de novo.')
    }
    // Deu certo ou não, relê: "já foi confirmado" mostra que a tela estava atrasada.
    try {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['jobs'] }),
        qc.invalidateQueries({ queryKey: CHAVE_MUDANCA_DO_PEDIDO }),
      ])
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  // Sem o pedido lido não se sabe se já há valor novo guardado: os botões esperam.
  const pronto = pedido !== null
  return (
    <>
      {p.pendencias.map((v) => {
        const situacao = situacaoDoValorPendente(v, proposta)
        return (
          <div key={v.id} className="ficha-acoes">
            <span className="aviso-texto" role="status">
              {textoDaPendencia(v, situacao, onde(v.destinoId))}
            </span>
            <span className="espaco" />
            {pronto && p.podeConfirmar && situacao.tipo === 'a-confirmar' && (
              <>
                <BotaoConfirmado
                  rotulo="O valor continua o mesmo"
                  rotuloConfirmar="Confirmar: o valor continua o mesmo"
                  variante="primario"
                  disabled={p.desligado || gravando}
                  aoConfirmar={() => void confirmar(v.id)}
                />
                {p.aoInformar && (
                  <Botao tamanho="pequeno" disabled={p.desligado || gravando} onClick={p.aoInformar}>
                    Informar valor novo
                  </Botao>
                )}
              </>
            )}
          </div>
        )
      })}
      {erro && (
        <span className="erro" role="alert">
          {erro}
        </span>
      )}
    </>
  )
}
