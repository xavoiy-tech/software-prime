import { useState } from 'react'
import { Botao, CaixaMarcar, CampoSelecao, CampoValor } from '@/app/ui'
import { MOEDAS_DO_CLIENTE, type Moeda, moedasParaEscolha, mostraEscolhaDeMoeda, simboloMoeda } from '@/domain/dinheiro'
import {
  AVISO_MOEDA_NO_DOCUMENTO_FINAL,
  arredondarTotal,
  definirTotalManual,
  dispensarMinimo,
  mudarBV,
  mudarDesconto,
  mudarMoeda,
  mudarUrgencia,
} from '@/domain/orcamento/formularioValores'
import type { TipoValor } from '@/domain/orcamento/gravacao'
import { ajustesDoTotal } from '@/domain/orcamento/valoresDaTela'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'
import { CampoPorcentagem } from './CampoPorcentagem'
import { useMoedaRetirada } from './useMoedaRetirada'

/** Tipo do desconto e do B.V.: percentual ou valor na moeda do orçamento. */
const tiposDe = (moeda: Moeda) => [
  { valor: 'pct', rotulo: '%' },
  { valor: 'valor', rotulo: simboloMoeda(moeda) },
]

/** Mínimo do cliente, urgência, desconto, B.V., valor final e moeda do orçamento (V17–V22). */
export function AjustesDoTotal() {
  const { estado, alterar, calculo, cadastros, somenteLeitura, registrarCampo } = useFormularioOrcamento()
  const [descontoLigado, setDescontoLigado] = useState(false)
  const [bvLigado, setBvLigado] = useState(false)
  const [totalLigado, setTotalLigado] = useState(false)
  const orc = estado.orc
  const moeda = orc.moeda
  // T-139: o US$ não é mais oferecido; só aparece (com o R$) no orçamento que já está em US$.
  const moedasDoCampo = moedasParaEscolha(MOEDAS_DO_CLIENTE, useMoedaRetirada([moeda], MOEDAS_DO_CLIENTE))
  const a = ajustesDoTotal(estado, calculo, cadastros.cliente)

  const temDesconto = (orc.descontoPct ?? 0) > 0 || (orc.descontoValor ?? 0) > 0
  const comDesconto = descontoLigado || temDesconto
  const temBv = (orc.bvValor ?? 0) > 0
  const comBv = bvLigado || temBv
  const comTotal = totalLigado || orc.totalManual !== null

  return (
    <div className="orc-ajustes">
      {mostraEscolhaDeMoeda(moedasDoCampo) && (
        <div className="orc-linha">
          <CampoSelecao
            rotulo="Moeda do orçamento"
            opcoes={moedasDoCampo.map((m) => ({ valor: m, rotulo: simboloMoeda(m) }))}
            value={moeda}
            disabled={!!estado.documentoFinal}
            title={estado.documentoFinal ? AVISO_MOEDA_NO_DOCUMENTO_FINAL : undefined}
            onChange={(e) => {
              const nova = e.target.value as Moeda
              alterar((x) => mudarMoeda(x, nova))
            }}
          />
        </div>
      )}

      {a.minimo && (
        <div className="orc-ajuste">
          <p className="nota">{a.minimo.frase}</p>
          {a.minimo.mostrarCaixa && (
            <CaixaMarcar
              rotulo="Não aplicar o mínimo"
              checked={a.minimo.dispensado}
              onChange={(e) => {
                const dispensa = e.target.checked
                alterar((x) => dispensarMinimo(x, dispensa))
              }}
            />
          )}
        </div>
      )}

      {a.urgenciaVisivel && (
        <div className="orc-ajuste orc-linha">
          <CaixaMarcar
            rotulo="Taxa de urgência?"
            checked={orc.urgente}
            onChange={(e) => {
              const ativa = e.target.checked
              alterar((x) => mudarUrgencia(x, { ativa }))
            }}
          />
          {orc.urgente && (
            <CampoPorcentagem
              rotulo="Percentual da urgência"
              pct={orc.urgenciaPct}
              aoMudar={(pct) => alterar((x) => mudarUrgencia(x, { ativa: true, pct: pct ?? 0 }))}
            />
          )}
        </div>
      )}

      {a.descontoVisivel && (
        <div className="orc-ajuste">
          <div className="orc-linha">
            <CaixaMarcar
              rotulo="Desconto?"
              checked={comDesconto}
              onChange={(e) => {
                const ligar = e.target.checked
                setDescontoLigado(ligar)
                if (!ligar) alterar((x) => mudarDesconto(x, { tipo: x.orc.descontoTipo, pct: null, valor: null }))
              }}
            />
            {comDesconto && (
              <>
                <CampoSelecao
                  rotulo="Desconto em"
                  opcoes={tiposDe(moeda)}
                  value={orc.descontoTipo}
                  onChange={(e) => {
                    const tipo = e.target.value as TipoValor
                    alterar((x) => mudarDesconto(x, { tipo, pct: null, valor: null }))
                  }}
                />
                {orc.descontoTipo === 'pct' ? (
                  <CampoPorcentagem
                    rotulo="Desconto"
                    pct={orc.descontoPct}
                    aoMudar={(pct) => alterar((x) => mudarDesconto(x, { tipo: 'pct', pct, valor: null }))}
                  />
                ) : (
                  <CampoValor
                    rotulo={`Desconto (${simboloMoeda(moeda)})`}
                    centavos={orc.descontoValor}
                    aoMudar={(valor, valido) => {
                      if (valido) alterar((x) => mudarDesconto(x, { tipo: 'valor', pct: null, valor }))
                    }}
                  />
                )}
              </>
            )}
          </div>
          {comDesconto && a.descontoEquivalente && <p className="nota">{a.descontoEquivalente}</p>}
        </div>
      )}

      <div className="orc-ajuste">
        <div className="orc-linha">
          <CaixaMarcar
            rotulo="B.V.?"
            checked={comBv}
            onChange={(e) => {
              const ligar = e.target.checked
              setBvLigado(ligar)
              if (!ligar) alterar((x) => mudarBV(x, { ativo: false, tipo: x.orc.bvTipo, valor: null }))
            }}
          />
          {comBv && (
            <>
              <CampoSelecao
                rotulo="B.V. em"
                opcoes={tiposDe(moeda)}
                value={orc.bvTipo}
                onChange={(e) => {
                  const tipo = e.target.value as TipoValor
                  alterar((x) => mudarBV(x, { ativo: true, tipo, valor: null }))
                }}
              />
              {orc.bvTipo === 'pct' ? (
                <CampoPorcentagem
                  rotulo="B.V."
                  pct={orc.bvValor}
                  aoMudar={(valor) => alterar((x) => mudarBV(x, { ativo: true, tipo: 'pct', valor }))}
                />
              ) : (
                <CampoValor
                  rotulo={`B.V. (${simboloMoeda(moeda)})`}
                  centavos={orc.bvValor}
                  aoMudar={(valor, valido) => {
                    if (valido) alterar((x) => mudarBV(x, { ativo: true, tipo: 'valor', valor }))
                  }}
                />
              )}
            </>
          )}
        </div>
        {comBv && a.bv && <p className="nota">{a.bv}</p>}
      </div>

      {a.podeAjustarOValorFinal && (
        <div className="orc-ajuste">
          <div className="orc-linha">
            <CaixaMarcar
              rotulo="Ajustar o valor final?"
              checked={comTotal}
              onChange={(e) => {
                const ligar = e.target.checked
                setTotalLigado(ligar)
                if (!ligar) alterar((x) => definirTotalManual(x, null))
              }}
            />
            {comTotal && (
              <>
                <CampoValor
                  rotulo={`Valor final (${simboloMoeda(moeda)})`}
                  centavos={orc.totalManual}
                  aoMudar={(centavos, valido) => {
                    if (valido) alterar((x) => definirTotalManual(x, centavos))
                  }}
                  {...registrarCampo({ nome: 'totalManual' })}
                />
                {!somenteLeitura && (
                  <Botao
                    tamanho="pequeno"
                    title="Sobe para o próximo múltiplo de 5 acima do valor calculado"
                    onClick={() => alterar((x) => arredondarTotal(x, a.calculado))}
                  >
                    Arredondar
                  </Botao>
                )}
              </>
            )}
          </div>
          {comTotal && a.ajuste && <p className="nota">{a.ajuste}</p>}
        </div>
      )}
    </div>
  )
}
