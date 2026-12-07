import { useMemo } from 'react'
import { Botao, CampoSelecao, CampoTexto } from '@/app/ui'
import { formatarDinheiro } from '@/domain/formato'
import {
  mudarPrecoDaFormatacao,
  mudarPrecoDoDestino,
  mudarUnidade,
  mudarUnidadeDoVideo,
  recolocarTaxaPorArquivo,
  tirarTaxaPorArquivo,
} from '@/domain/orcamento/formularioValores'
import { type LinhaDaTela, linhasDoItem, taxasNaMoeda } from '@/domain/orcamento/valoresDaTela'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { ApostilamentoAvulso } from './ApostilamentoAvulso'
import { CampoPreco } from './CampoPreco'
import { CotacaoExterna } from './CotacaoExterna'
import { ExtrasDaJuramentada } from './ExtrasDaJuramentada'

const UNIDADES = [
  { valor: 'palavra', rotulo: 'Palavra' },
  { valor: 'lauda', rotulo: 'Lauda' },
]

/** Uma linha de serviço: rótulo, unidade, quantidade, preço e subtotal (V4–V7). O subtotal vem do cálculo. */
function LinhaDeServico({ n, linha }: { n: number; linha: LinhaDaTela }) {
  const { alterar, registrarCampo, somenteLeitura } = useFormularioOrcamento()
  const k = linha.destino ?? 0
  const rotuloDoPreco = linha.unidade ? `Preço ${linha.unidade}` : 'Preço'

  function mudarPreco(preco: number | null) {
    if (linha.campo === 'precoFormatacao') alterar((e) => mudarPrecoDaFormatacao(e, n, preco))
    else if (linha.campo) {
      const campo = linha.campo
      alterar((e) => mudarPrecoDoDestino(e, n, k, campo, preco))
    }
  }

  return (
    <div className="orc-valor-linha">
      <b className="orc-valor-rotulo">{linha.rotulo}</b>
      <div className="orc-linha">
        {linha.unidadeAlternavel && linha.unidadeValor && (
          <CampoSelecao
            rotulo="Unidade"
            opcoes={UNIDADES}
            value={linha.unidadeValor}
            onChange={(e) => {
              const unidade = e.target.value as 'palavra' | 'lauda'
              alterar((x) =>
                linha.unidadeAlternavel === 'video' ? mudarUnidadeDoVideo(x, n, unidade) : mudarUnidade(x, n, unidade),
              )
            }}
          />
        )}
        <CampoTexto
          rotulo="Quantidade"
          className="num orc-somente"
          readOnly
          tabIndex={-1}
          value={linha.quantidade ?? ''}
        />
        {linha.campo ? (
          <CampoPreco
            rotulo={rotuloDoPreco}
            preco={linha.preco}
            aoMudar={mudarPreco}
            {...(linha.falta ? registrarCampo({ nome: linha.falta.nome, item: n, alvo: linha.falta.alvo }) : {})}
          />
        ) : (
          <CampoTexto
            rotulo={linha.unidade ? `Valor ${linha.unidade}` : 'Valor'}
            className="num orc-somente"
            readOnly
            tabIndex={-1}
            value={linha.precoTexto ?? '—'}
          />
        )}
        <CampoTexto
          rotulo="Subtotal"
          className="num orc-somente"
          readOnly
          tabIndex={-1}
          value={formatarDinheiro(linha.subtotal, linha.moeda)}
        />
        {linha.podeTirarTaxa && !somenteLeitura && (
          <Botao
            tamanho="linha"
            aria-label="Tirar a taxa mínima por arquivo do serviço"
            title="Tira a taxa mínima por arquivo de todos os idiomas deste serviço"
            onClick={() => alterar((e) => tirarTaxaPorArquivo(e, n))}
          >
            ×
          </Botao>
        )}
      </div>
    </div>
  )
}

/** Todas as linhas de valor de um serviço: preços, cotação, taxa, extras da juramentada e apostilamento avulso. */
export function LinhasDoItem({ n }: { n: number }) {
  const { estado, alterar, calculo, cadastros, somenteLeitura } = useFormularioOrcamento()
  const taxas = useMemo(
    () => taxasNaMoeda(cadastros.parametros.calculo.taxasArquivo, estado.orc.moeda),
    [cadastros.parametros.calculo.taxasArquivo, estado.orc.moeda],
  )
  const { linhas, taxaRemovida } = linhasDoItem(estado, calculo, n, cadastros.catalogo, taxas)
  const it = estado.orc.itens[n]
  if (!it) return null
  const apostilamento = it.servico === 'apostilamento'

  return (
    <section className="orc-valores-item">
      {linhas.map((l) =>
        l.tipo === 'cotacao' ? (
          <CotacaoExterna key={l.chave} n={n} k={l.destino ?? 0} linha={l} />
        ) : (
          <LinhaDeServico key={l.chave} n={n} linha={l} />
        ),
      )}
      {taxaRemovida && (
        <p className="nota orc-linha">
          Sem taxa mínima por arquivo neste serviço.
          {!somenteLeitura && (
            <Botao tamanho="pequeno" onClick={() => alterar((e) => recolocarTaxaPorArquivo(e, n))}>
              Recolocar
            </Botao>
          )}
        </p>
      )}
      {apostilamento ? <ApostilamentoAvulso n={n} /> : <ExtrasDaJuramentada n={n} />}
    </section>
  )
}
