import { useEffect, useMemo, useRef } from 'react'
import type { DataISO } from '@/domain/diasUteis'
import {
  acompanharDataDaSugestao,
  type ContextoDoPrazo,
  sincronizarPrazo,
  situacaoDoPrazo,
  usarSugestaoDoPrazo,
} from '@/domain/orcamento/formularioPrazo'
import { useFormularioOrcamento } from './ProvedorDoFormulario'
import { AvisosDoPrazo, SugestaoDoPrazo } from './prazo/AvisosDoPrazo'
import { DataDoPrazo } from './prazo/DataDoPrazo'
import { DiasDoPrazo } from './prazo/DiasDoPrazo'
import { PrazoDasOpcoes } from './prazo/PrazoDasOpcoes'
import { TipoDePrazo } from './prazo/TipoDePrazo'

/**
 * Prazo do orçamento (T-57, N-25): tipo, sugestão em dias úteis, dias ou data, horário, prazo para o cliente,
 * prazo de cada opção e avisos. Aparece depois dos serviços completos (R26 da T-54). Lê e altera o estado só por
 * `useFormularioOrcamento()`. O efeito mantém o prazo guardado em dia com o resto do orçamento (palavras,
 * idiomas, extras, cotação), só fora do modo só leitura; fica aqui, no componente raiz, para rodar também
 * quando a seção não aparece (só Interpretação).
 */
export function SecaoPrazo() {
  const { estado, alterar, cadastros, somenteLeitura } = useFormularioOrcamento()
  // Só existem enquanto a janela está aberta: a data digitada por último (R2) e a última data aplicada pela
  // sugestão (R10). Fechar a janela só faz a data deixar de acompanhar a sugestão.
  const ultimaDigitada = useRef<DataISO | null>(null)
  const ultimaAutomatica = useRef<DataISO | null>(null)

  const { catalogo, parametros, hoje, calendario } = cadastros
  const ctx = useMemo<ContextoDoPrazo>(
    () => ({ catalogo, parametros: parametros.prazo, hoje, calendario }),
    [catalogo, parametros, hoje, calendario],
  )

  const { orc } = estado
  // Roda a cada mudança do orçamento; a ação lê o estado mais recente e devolve o mesmo objeto quando nada muda.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `orc` só dispara o efeito
  useEffect(() => {
    if (somenteLeitura) return
    alterar((e) => {
      const a = acompanharDataDaSugestao(sincronizarPrazo(e, ctx), ultimaAutomatica.current, ctx)
      ultimaAutomatica.current = a.ultimaAutomatica
      return { estado: a.estado, aviso: a.aviso }
    })
  }, [orc, somenteLeitura, alterar, ctx])

  const situacao = useMemo(() => {
    try {
      return situacaoDoPrazo(orc, ctx)
    } catch (erro) {
      // Só a configuração do prazo inválida vira a frase na tela; erro de programação continua aparecendo.
      if (erro instanceof RangeError) return null
      throw erro
    }
  }, [orc, ctx])

  if (!situacao) return <p className="erro">Não foi possível calcular o prazo.</p>
  if (situacao.soInterpretacao) return null

  const tipo = orc.prazoTipo
  const idealOuFatal = tipo === 'ideal' || tipo === 'fatal'
  return (
    <section className="orc-prazo">
      <TipoDePrazo
        ctx={ctx}
        dataLembrada={ultimaDigitada.current}
        aoEscolher={() => {
          ultimaAutomatica.current = null
        }}
      />
      <SugestaoDoPrazo
        situacao={situacao}
        aoUsar={() =>
          alterar((e) => {
            const r = usarSugestaoDoPrazo(e, ctx)
            ultimaAutomatica.current = r.dataAutomatica
            return r.resultado
          })
        }
      />
      {idealOuFatal && !situacao.comOpcoes && <DiasDoPrazo ctx={ctx} situacao={situacao} />}
      {idealOuFatal && situacao.comOpcoes && <PrazoDasOpcoes ctx={ctx} situacao={situacao} />}
      {tipo === 'data' && (
        <DataDoPrazo
          ctx={ctx}
          situacao={situacao}
          aoDigitarData={(data) => {
            ultimaDigitada.current = data
          }}
        />
      )}
      <AvisosDoPrazo situacao={situacao} />
    </section>
  )
}
