import { useEffect, useId, useRef, useState } from 'react'
import { Autocompletar, Botao, CaixaMarcar, CampoSelecao, CampoValor } from '@/app/ui'
import { Rotulado } from '@/app/ui/Campos'
import { MOEDAS_DO_FORNECEDOR, type Moeda, moedasParaEscolha, opcoesDeMoeda, simboloMoeda } from '@/domain/dinheiro'
import { formatarDinheiro, formatarValor, lerCampoValor } from '@/domain/formato'
import {
  ATALHOS_DE_ACRESCIMO,
  definirValorAoCliente,
  escolherFornecedor,
  marcarEstimada,
  mudarAcrescimo,
  mudarMoedaDoFornecedor,
  mudarPrazoDoFornecedor,
  mudarValorDoFornecedor,
  usarAtalhoDeAcrescimo,
} from '@/domain/orcamento/formularioValores'
import {
  avisoDoNome,
  fornecedorDigitado,
  fornecedoresDoAlvo,
  type LinhaDaTela,
  textoDaCotacao,
  textoDoPercentual,
} from '@/domain/orcamento/valoresDaTela'
import { useFornecedoresDoOrcamento } from '@/lib/valoresDoOrcamento'
import { CampoNumero } from '../CamposDoBloco'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { CampoPorcentagem } from './CampoPorcentagem'
import { Interpretes } from './Interpretes'
import { useMoedaRetirada } from './useMoedaRetirada'

/**
 * "Valor ao cliente": o texto é local e só vale ao sair do campo (o acréscimo recalculado muda o valor, e o campo
 * não deve se reescrever enquanto se digita). Se a ação for recusada, o campo volta ao valor que vale.
 */
function ValorAoCliente({
  centavos,
  rotulo,
  aoAplicar,
  ...resto
}: {
  centavos: number | null
  rotulo: string
  aoAplicar: (centavos: number | null) => void
  'data-campo'?: string
}) {
  const id = useId()
  const emFoco = useRef(false)
  const [texto, setTexto] = useState(centavos === null ? '' : formatarValor(centavos))
  const [erro, setErro] = useState<string | null>(null)
  // Sobe a cada saída do campo: mesmo recusada a ação (valor igual), o texto volta ao que vale, sem quadro intermediário.
  const [saidas, setSaidas] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `saidas` só força a releitura do valor que vale
  useEffect(() => {
    if (!emFoco.current) setTexto(centavos === null ? '' : formatarValor(centavos))
  }, [centavos, saidas])

  return (
    <Rotulado rotulo={rotulo} erro={erro} id={id}>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        className="num"
        value={texto}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? `${id}-erro` : undefined}
        onFocus={() => {
          emFoco.current = true
        }}
        onChange={(e) => {
          setTexto(e.target.value)
          setErro(null)
        }}
        onBlur={() => {
          emFoco.current = false
          const lido = lerCampoValor(texto)
          if (!lido.valido) {
            setErro('Valor inválido')
            return
          }
          if (lido.centavos !== centavos) aoAplicar(lido.centavos)
          setSaidas((x) => x + 1)
        }}
        {...resto}
      />
    </Rotulado>
  )
}

/** Cotação externa de um destino (V8–V11) ou, em Interpretação, a lista de intérpretes (V12). */
export function CotacaoExterna({ n, k, linha }: { n: number; k: number; linha: LinhaDaTela }) {
  const { estado, alterar, calculo, cadastros, somenteLeitura, registrarCampo } = useFormularioOrcamento()
  const { externos } = useFornecedoresDoOrcamento()
  const idUnidade = useId()
  // T-139: o US$ fica na lista se a cotação ou o orçamento já o têm (cotação nova em orçamento antigo nasce em US$).
  const usdVisto = useMoedaRetirada(
    [estado.orc.itens[n]?.destinos[k]?.cotacao?.fornecedorMoeda ?? null, estado.orc.moeda],
    MOEDAS_DO_FORNECEDOR,
  )
  const it = estado.orc.itens[n]
  const d = it?.destinos[k]
  if (!it || !d) return null

  const c = d.cotacao
  const moeda = estado.orc.moeda
  const interpretacao = it.servico === 'interpretacao'
  const texto = textoDaCotacao(estado, calculo, n, k, cadastros.parametros.calculo, {
    hoje: cadastros.hoje,
    calendario: cadastros.calendario,
  })
  if (!texto) return null
  const equipe = cadastros.pessoas.filter((p) => p.tipo === 'INT')
  const digitado = fornecedorDigitado(c?.fornecedorNome ?? '', externos, equipe)
  const aviso = avisoDoNome(digitado)
  const moedaDoFornecedor = texto.moedaDoFornecedor
  const etapa2 = it.dupla?.etapa === 2
  const campoDaFalta = registrarCampo({ nome: 'cotacao', item: n, alvo: k })

  return (
    <div className="orc-valor-linha orc-cotacao">
      <b className="orc-valor-rotulo">
        {linha.rotulo} <span className="orc-etiqueta">cotação externa</span>
      </b>
      {interpretacao && <Interpretes n={n} k={k} />}
      <div className="orc-linha orc-cotacao-campos">
        {!interpretacao && (
          <div className="orc-cotacao-grupo">
            <div className="orc-foco">
              <Autocompletar
                rotulo="Fornecedor"
                opcoes={fornecedoresDoAlvo(externos, it, k, c?.fornecedorId ?? null)}
                valor={c?.fornecedorId ?? c?.fornecedorNome ?? ''}
                abrirAoClicar
                permitirLivre
                aoMudar={(v, opcao) => {
                  alterar((e, ctx) =>
                    escolherFornecedor(e, n, k, opcao ? { id: opcao.valor } : { nome: v }, externos, ctx),
                  )
                }}
              />
            </div>
            <CampoValor
              rotulo={`Valor do fornecedor (${simboloMoeda(moedaDoFornecedor)})`}
              centavos={c?.fornecedorValor ?? null}
              aoMudar={(centavos, valido) => {
                if (valido) alterar((e, ctx) => mudarValorDoFornecedor(e, n, k, centavos, ctx))
              }}
              {...campoDaFalta}
            />
            <div className="orc-cotacao-prazo">
              <CampoNumero
                rotulo="Prazo do fornecedor"
                aria-describedby={idUnidade}
                valor={c?.fornecedorPrazoDu ?? null}
                aoMudar={(dias) => alterar((e, ctx) => mudarPrazoDoFornecedor(e, n, k, dias, ctx))}
              />
              <span className="orc-unidade" id={idUnidade}>
                dias úteis
              </span>
            </div>
          </div>
        )}
        <div className="orc-cotacao-grupo">
          <CampoSelecao
            rotulo="Moeda do fornecedor"
            opcoes={opcoesDeMoeda(moedasParaEscolha(MOEDAS_DO_FORNECEDOR, usdVisto))}
            value={moedaDoFornecedor}
            onChange={(e) => {
              const nova = e.target.value as Moeda
              alterar((x, ctx) => mudarMoedaDoFornecedor(x, n, k, nova, ctx))
            }}
          />
          {texto.mesmaMoeda && (
            <CampoPorcentagem
              rotulo="Acréscimo"
              pct={c?.acrescimoPct ?? texto.acrescimoEfetivo}
              aoMudar={(pct) => alterar((e, ctx) => mudarAcrescimo(e, n, k, pct, ctx))}
            />
          )}
          <ValorAoCliente
            rotulo={`Valor ao cliente (${simboloMoeda(moeda)})`}
            centavos={texto.valorAoCliente}
            aoAplicar={(centavos) => alterar((e, ctx) => definirValorAoCliente(e, n, k, centavos, ctx))}
          />
        </div>
      </div>
      {aviso && !interpretacao && <p className="nota">{aviso}</p>}
      {texto.totalDosInterpretes && <p className="nota">{texto.totalDosInterpretes}</p>}
      {texto.prazo?.aviso && <p className="aviso-texto">{texto.prazo.aviso}</p>}
      <div className="orc-cotacao-atalhos">
        {texto.mesmaMoeda && !somenteLeitura && (
          <span className="orc-botoes">
            {ATALHOS_DE_ACRESCIMO.map((pct) => (
              <Botao
                key={pct}
                tamanho="pequeno"
                onClick={() => alterar((e, ctx) => usarAtalhoDeAcrescimo(e, n, k, pct, ctx))}
              >
                +{textoDoPercentual(pct)}%
              </Botao>
            ))}
          </span>
        )}
        <b className="orc-cotacao-total">
          <span className="so-leitor">Subtotal: </span>
          {formatarDinheiro(linha.subtotal, linha.moeda)}
        </b>
      </div>
      {texto.nossoValor && <p className="nota">{texto.nossoValor}</p>}
      {texto.moedasDiferentes && <p className="aviso-texto">{texto.moedasDiferentes}</p>}
      {!interpretacao && (
        <CaixaMarcar
          rotulo={
            <>
              Valor estimado: o fornecedor confirma o valor final depois
              {etapa2 && <span className="nota-celula"> (quando receber a tradução intermediária)</span>}
            </>
          }
          checked={c?.estimada ?? false}
          onChange={(e) => {
            const marcada = e.target.checked
            alterar((x, ctx) => marcarEstimada(x, n, k, marcada, ctx))
          }}
        />
      )}
    </div>
  )
}
