import { type ContextoDoPrazo, digitarDiasDaOpcao, type SituacaoDoPrazo } from '@/domain/orcamento/formularioPrazo'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { CampoDias } from './CampoDias'
import { FRASE_CONFERIR_FORNECEDOR } from './DiasDoPrazo'

/** Prazo ideal ou fatal de cada opção: uma linha por opção; o prazo geral é a maior data (R11). */
export function PrazoDasOpcoes({ ctx, situacao }: { ctx: ContextoDoPrazo; situacao: SituacaoDoPrazo }) {
  const { estado, alterar, registrarCampo } = useFormularioOrcamento()
  const fatal = estado.orc.prazoTipo === 'fatal'
  return (
    <fieldset className="orc-pergunta orc-prazo-opcoes">
      <legend>{fatal ? 'Prazo fatal de cada opção *' : 'Prazo ideal de cada opção *'}</legend>
      {situacao.porOpcao.map((o) => (
        <div
          key={o.indice}
          className={`orc-prazo-linha${situacao.confirmarComFornecedor && o.sugestao.tipo === 'manual_fornecedor' && !o.manual && o.dias !== null ? ' orc-prazo-confirmar' : ''}`}
        >
          <CampoDias
            rotulo={`${o.rotulo} *`}
            valor={o.dias}
            aoMudar={(dias) => alterar((e) => digitarDiasDaOpcao(e, o.indice, dias, ctx))}
            {...(o.indice === 0 ? registrarCampo({ nome: 'prazo' }) : {})}
          />
          <span className="orc-prazo-unidade">
            {/* Um texto corrido só: dentro da caixa flexível, pedaços soltos perderiam os espaços. */}
            <span>
              dias úteis
              {o.textoCliente && o.dias !== null && <> · cliente: {o.textoCliente}</>}
              {o.textoSugestao && (
                <>
                  {' · '}
                  <span title={o.decomposicao || undefined}>{o.textoSugestao}</span>
                </>
              )}
            </span>
          </span>
        </div>
      ))}
      {situacao.confirmarComFornecedor && <p className="orc-prazo-aviso">{FRASE_CONFERIR_FORNECEDOR}</p>}
    </fieldset>
  )
}
