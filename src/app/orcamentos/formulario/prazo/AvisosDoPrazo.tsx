import { Botao } from '@/app/ui'
import type { SituacaoDoPrazo } from '@/domain/orcamento/formularioPrazo'
import { nomeDoIdioma } from '@/domain/orcamento/item'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

/** "Sugestão do sistema: N dias úteis — a conta" e o botão "Usar …" (R3, R4). */
export function SugestaoDoPrazo({ situacao, aoUsar }: { situacao: SituacaoDoPrazo; aoUsar: () => void }) {
  const { somenteLeitura } = useFormularioOrcamento()
  const { botaoUsar } = situacao
  return (
    <p className="orc-prazo-sugestao">
      {situacao.textoSugestao}
      {situacao.decomposicao && <> — {situacao.decomposicao}</>}
      {botaoUsar && !somenteLeitura && (
        <>
          {' '}
          <Botao tamanho="pequeno" onClick={aoUsar}>
            {botaoUsar.rotulo}
          </Botao>
        </>
      )}
    </p>
  )
}

/** Fornecedor externo, feriado e prazo menor que a sugestão (R13, R14, R15). */
export function AvisosDoPrazo({ situacao }: { situacao: SituacaoDoPrazo }) {
  const { cadastros } = useFormularioOrcamento()
  const nome = (codigo: string | null) => (codigo ? nomeDoIdioma(cadastros.catalogo, codigo) : null)
  return (
    <>
      {situacao.fornecedores.map((f) => {
        const par = [nome(f.idiomaOrigem), nome(f.idiomaDestino)].filter(Boolean).join(' → ')
        return (
          <div key={`${f.idiomaOrigem}-${f.idiomaDestino}-${f.texto}`} className="orc-prazo-fornecedor">
            <p className="nota">
              {f.comPrazo && par && <b>{par}: </b>}
              {f.texto}
            </p>
            {f.aviso && <p className="orc-prazo-alerta">{f.aviso}</p>}
          </div>
        )
      })}
      {situacao.avisoFeriado && <p className="orc-prazo-aviso">{situacao.avisoFeriado}</p>}
      {situacao.alertaAntesDaSugestao && <p className="orc-prazo-alerta">{situacao.alertaAntesDaSugestao}</p>}
    </>
  )
}
