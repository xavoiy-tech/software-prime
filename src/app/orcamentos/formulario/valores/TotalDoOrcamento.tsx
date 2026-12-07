import { formatarDinheiro } from '@/domain/formato'
import { totalDaTela } from '@/domain/orcamento/valoresDaTela'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

/** "Valor total" e, com opções, o valor de cada uma (V25). O total vem do cálculo. */
export function TotalDoOrcamento() {
  const { estado, calculo } = useFormularioOrcamento()
  if (!calculo.total) return null
  const t = totalDaTela(estado, calculo)

  return (
    <div className="orc-total">
      <p className="orc-total-linha">
        <span className="campo-rotulo">Valor total</span>
        <b className="num">{formatarDinheiro(t.total, t.moeda)}</b>
      </p>
      {t.opcoes.length > 0 && (
        <>
          <span className="campo-rotulo">Valor por opção</span>
          <ul className="orc-opcoes">
            {t.opcoes.map((o) => (
              <li key={o.rotulo}>
                <span>
                  {o.rotulo}
                  {o.deBruto !== null && (
                    <span className="nota-celula"> · de {formatarDinheiro(o.deBruto, t.moeda)}, com desconto</span>
                  )}
                </span>
                <b className="num">{formatarDinheiro(o.valor, t.moeda)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
