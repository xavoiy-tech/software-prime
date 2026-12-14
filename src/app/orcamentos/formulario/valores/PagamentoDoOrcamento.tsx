import { useEffect, useState } from 'react'
import { CampoSelecao, CampoTexto } from '@/app/ui'
import { tipoDoCliente } from '@/domain/orcamento/formularioCabecalho'
import { mudarCondicao, mudarFormaPagamento, preencherFormaDoCliente } from '@/domain/orcamento/formularioValores'
import {
  campoExtraDaCondicao,
  condicoesDaLista,
  formasDaLista,
  rotuloDaCondicao,
} from '@/domain/orcamento/valoresDaTela'
import { CampoNumero } from '../CamposDoBloco'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { ParcelasDoOrcamento } from './ParcelasDoOrcamento'

/** Condição de pagamento (V23) e forma de pagamento (V24; escondida para pessoa física). */
export function PagamentoDoOrcamento() {
  const { estado, alterar, cadastros, somenteLeitura, registrarCampo, naMudanca } = useFormularioOrcamento()
  const { orc } = estado
  const { condicoes, formas, cliente, clientes } = cadastros
  const [textoOutro, setTextoOutro] = useState(orc.condicaoTexto ?? '')

  // Texto mudado por fora (carregar, trocar de condição): mostra o do estado; o que a pessoa digita não é reescrito.
  useEffect(() => {
    setTextoOutro((atual) => ((orc.condicaoTexto ?? '') === atual.trim() ? atual : (orc.condicaoTexto ?? '')))
  }, [orc.condicaoTexto])

  // V24: sem forma no orçamento, entra a forma do cliente (só em edição).
  const formaDoCliente = cliente?.formaPagamento ?? null
  useEffect(() => {
    if (somenteLeitura || naMudanca || orc.formaPagamento || !formaDoCliente) return
    alterar((e) => preencherFormaDoCliente(e, formaDoCliente))
  }, [somenteLeitura, naMudanca, orc.formaPagamento, formaDoCliente, alterar])

  const lista = condicoesDaLista(condicoes, orc.condicaoPagamento)
  const opcoesDaCondicao = [
    { valor: '', rotulo: '' },
    ...lista.map((c) => ({ valor: c.codigo, rotulo: rotuloDaCondicao(c) })),
  ]
  const extra = campoExtraDaCondicao(orc.condicaoPagamento, lista)
  const mostrarForma = tipoDoCliente(estado, clientes) !== 'pf'
  const opcoesDaForma = [
    { valor: '', rotulo: '' },
    ...formasDaLista(formas, orc.formaPagamento).map((f) => ({ valor: f.codigo, rotulo: f.nome })),
  ]

  // Na mudança do pedido, o pagamento fica o aprovado (T-162, revisão C1, item 3).
  return (
    <fieldset className="orc-sem-moldura orc-pagamento" disabled={!!naMudanca}>
      <div className="orc-linha">
        <CampoSelecao
          rotulo="Condição de pagamento *"
          opcoes={opcoesDaCondicao}
          value={orc.condicaoPagamento ?? ''}
          onChange={(e) => {
            const codigo = e.target.value || null
            setTextoOutro('')
            alterar((x) => mudarCondicao(x, { codigo, dias: null, texto: null }, lista))
          }}
          {...registrarCampo({ nome: 'condicaoPagamento' })}
        />
        {extra === 'dias' && (
          <CampoNumero
            rotulo="Prazo (dias)"
            valor={orc.condicaoDias}
            aoMudar={(dias) =>
              alterar((x) => mudarCondicao(x, { codigo: orc.condicaoPagamento, dias, texto: null }, lista))
            }
          />
        )}
        {extra === 'texto' && (
          <CampoTexto
            rotulo="Especificar"
            value={textoOutro}
            onChange={(e) => {
              const texto = e.target.value
              setTextoOutro(texto)
              alterar((x) => mudarCondicao(x, { codigo: orc.condicaoPagamento, dias: null, texto }, lista))
            }}
          />
        )}
        {mostrarForma && (
          <CampoSelecao
            rotulo="Forma de pagamento"
            opcoes={opcoesDaForma}
            value={orc.formaPagamento ?? ''}
            onChange={(e) => {
              const forma = e.target.value || null
              alterar((x) => mudarFormaPagamento(x, forma))
            }}
            {...registrarCampo({ nome: 'formaPagamento' })}
          />
        )}
      </div>
      <ParcelasDoOrcamento />
    </fieldset>
  )
}
