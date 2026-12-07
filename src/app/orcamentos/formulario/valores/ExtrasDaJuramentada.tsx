import { Botao, CampoTexto, CampoValor } from '@/app/ui'
import { formatarDinheiro } from '@/domain/formato'
import { mudarExtra } from '@/domain/orcamento/formularioValores'
import { type ExtraDaTela, extrasDoItem, padroesDoCartorio } from '@/domain/orcamento/valoresDaTela'
import { useSalvarPadraoCartorio } from '@/lib/valoresDoOrcamento'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { CampoPorcentagem } from './CampoPorcentagem'

/** Um extra da juramentada marcado na entrega: valor, acréscimo do cartório, subtotal e "Salvar como padrão" (V14, V15). */
function LinhaDoExtra({ n, extra }: { n: number; extra: ExtraDaTela }) {
  const { estado, alterar, somenteLeitura, registrarCampo } = useFormularioOrcamento()
  const salvar = useSalvarPadraoCartorio()
  const moeda = estado.orc.moeda
  const porArquivo = extra.tipo === 'apostila' || extra.tipo === 'reconhecimento'
  const tipo = extra.tipo
  const rotuloDoValor = porArquivo ? `${extra.rotulo} (valor por arquivo)` : extra.rotulo

  return (
    <div className="orc-valor-linha">
      <div className="orc-linha">
        <CampoValor
          rotulo={rotuloDoValor}
          centavos={extra.valor}
          aoMudar={(centavos, valido) => {
            if (valido) alterar((e) => mudarExtra(e, n, tipo, 'valor', centavos))
          }}
          {...(extra.falta ? registrarCampo({ nome: extra.falta, item: n }) : {})}
        />
        {porArquivo && (
          <CampoPorcentagem
            rotulo="Acréscimo do cartório"
            pct={extra.acrescimo ?? extra.acrescimoEfetivo}
            aoMudar={(pct) => alterar((e) => mudarExtra(e, n, tipo, 'acrescimo', pct))}
          />
        )}
        <CampoTexto
          rotulo="Subtotal"
          className="num orc-somente"
          readOnly
          tabIndex={-1}
          value={formatarDinheiro(extra.subtotal, moeda)}
        />
        {extra.salvarComoPadrao !== null && !somenteLeitura && (
          <Botao
            tamanho="pequeno"
            disabled={salvar.isPending}
            title={`Salvar ${formatarDinheiro(extra.salvarComoPadrao, moeda)} como novo valor padrão do cartório`}
            onClick={() => {
              const valor = extra.salvarComoPadrao
              if (valor === null) return
              salvar.mutate(tipo === 'apostila' ? { apostila: valor } : { reconhecimentoFirma: valor })
            }}
          >
            Salvar como padrão
          </Botao>
        )}
      </div>
      {porArquivo && extra.valor === null && extra.padrao !== null && (
        <p className="nota">Sem valor digitado, vale o padrão do cartório: {formatarDinheiro(extra.padrao, moeda)}.</p>
      )}
      {porArquivo && extra.arquivos !== null && (
        <p className="nota">
          {extra.arquivos} arquivo{extra.arquivos === 1 ? '' : 's'} × valor por arquivo, com o acréscimo.
        </p>
      )}
    </div>
  )
}

/** Os extras da juramentada (CDT, apostila, reconhecimento, taxa de serviço, envio) que estão marcados na entrega. */
export function ExtrasDaJuramentada({ n }: { n: number }) {
  const { estado, calculo, cadastros } = useFormularioOrcamento()
  const padroes = padroesDoCartorio(cadastros.parametros.calculo)
  const extras = extrasDoItem(estado, calculo, n, padroes)
  if (!extras.length) return null
  return (
    <>
      {extras.map((x) => (
        <LinhaDoExtra key={x.tipo} n={n} extra={x} />
      ))}
    </>
  )
}
