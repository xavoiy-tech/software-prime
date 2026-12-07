import { Botao, CampoTexto, CampoValor } from '@/app/ui'
import { formatarDinheiro } from '@/domain/formato'
import { mudarApostilamento } from '@/domain/orcamento/formularioValores'
import { apostilamentoDoItem, padroesDoCartorio } from '@/domain/orcamento/valoresDaTela'
import { useSalvarPadraoCartorio } from '@/lib/valoresDoOrcamento'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { CampoPorcentagem } from './CampoPorcentagem'

/** Apostilamento avulso (V16): valor do cartório por apostila, acréscimo, taxa de serviço e a frase da conta. */
export function ApostilamentoAvulso({ n }: { n: number }) {
  const { estado, alterar, calculo, cadastros, somenteLeitura, registrarCampo } = useFormularioOrcamento()
  const salvar = useSalvarPadraoCartorio()
  const moeda = estado.orc.moeda
  const a = apostilamentoDoItem(estado, calculo, n, padroesDoCartorio(cadastros.parametros.calculo))
  if (!a) return null

  return (
    <div className="orc-valor-linha">
      <b className="orc-valor-rotulo">Apostilamento</b>
      <div className="orc-linha">
        <CampoValor
          rotulo="Valor do cartório por apostila"
          centavos={a.valorCartorio}
          aoMudar={(centavos, valido) => {
            if (valido) alterar((e) => mudarApostilamento(e, n, 'valorCartorio', centavos))
          }}
          {...registrarCampo({ nome: 'apostilamentoCartorio', item: n })}
        />
        <CampoPorcentagem
          rotulo="Acréscimo do cartório"
          pct={a.acrescimo ?? a.acrescimoEfetivo}
          aoMudar={(pct) => alterar((e) => mudarApostilamento(e, n, 'acrescimoPct', pct))}
        />
        <CampoValor
          rotulo="Taxa de serviço *"
          centavos={a.taxaServico}
          aoMudar={(centavos, valido) => {
            if (valido) alterar((e) => mudarApostilamento(e, n, 'taxaServico', centavos))
          }}
          {...registrarCampo({ nome: 'apostilamentoTaxa', item: n })}
        />
        <CampoTexto
          rotulo="Subtotal"
          className="num orc-somente"
          readOnly
          tabIndex={-1}
          value={formatarDinheiro(a.subtotal, moeda)}
        />
        {a.salvarComoPadrao !== null && !somenteLeitura && (
          <Botao
            tamanho="pequeno"
            disabled={salvar.isPending}
            title={`Salvar ${formatarDinheiro(a.salvarComoPadrao, moeda)} como novo valor padrão do cartório`}
            onClick={() => {
              const valor = a.salvarComoPadrao
              if (valor !== null) salvar.mutate({ apostila: valor })
            }}
          >
            Salvar como padrão
          </Botao>
        )}
      </div>
      {a.valorCartorio === null && a.padrao !== null && (
        <p className="nota">Sem valor digitado, vale o padrão do cartório: {formatarDinheiro(a.padrao, moeda)}.</p>
      )}
      <p className="nota">{a.frase}</p>
    </div>
  )
}
