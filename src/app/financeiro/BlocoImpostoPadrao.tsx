import { type KeyboardEvent, useRef, useState } from 'react'
import { Botao, CampoTexto, GradeFormulario, useAviso } from '@/app/ui'
import { lerImpostoPadrao } from '@/domain/configuracao'
import { formatarDecimalBR } from '@/domain/dinheiro'
import { mensagemDeErroDoImposto, useSalvarImpostoPadrao } from '@/lib/configuracao'

/**
 * Bloco "Imposto" (T-168, P-168-09): o imposto padrão, o de todo job (invoice não tem). O mesmo bloco aparece em
 * Configurações (coordenação) e no "Resumo e projeção" (coordenação e financeiro); quem mostra decide pelo perfil
 * (`podeAlterarImpostoPadrao`) e o banco confere de novo (`salvar_imposto_padrao`). Tem o próprio "Salvar": em
 * Configurações, fica fora do salvamento geral, para nunca gravar pela metade.
 */
export function BlocoImpostoPadrao({ atual }: { /** Imposto gravado, escala 2 (18% = 1800). */ atual: number }) {
  const salvar = useSalvarImpostoPadrao()
  const { avisar } = useAviso()
  const [texto, setTexto] = useState(() => formatarDecimalBR(atual, 2))
  const [erro, setErro] = useState<string | null>(null)
  // O valor que a tela mostra como gravado; o banco recusa se outra pessoa gravou outro depois.
  const [lido, setLido] = useState(atual)
  const ocupado = useRef(false)

  // A configuração foi relida com outro valor (outra pessoa mudou o imposto, ou a própria gravação voltou): o campo
  // passa a mostrar o atual e o próximo "Salvar" parte dele. A mensagem de erro, se houver, continua.
  const [visto, setVisto] = useState(atual)
  if (atual !== visto) {
    setVisto(atual)
    setLido(atual)
    setTexto(formatarDecimalBR(atual, 2))
  }

  async function gravar() {
    if (ocupado.current) return
    const leitura = lerImpostoPadrao(texto)
    if (!leitura.ok) {
      setErro(leitura.mensagem)
      return
    }
    setErro(null)
    setTexto(formatarDecimalBR(leitura.pct, 2))
    if (leitura.pct === lido) return
    ocupado.current = true
    try {
      await salvar.mutateAsync({ pct: leitura.pct, anterior: lido })
      setLido(leitura.pct)
      avisar('Imposto salvo')
    } catch (e) {
      setErro(
        (e as { code?: string } | null)?.code === 'PT409'
          ? 'O imposto foi alterado por outra pessoa. O campo mostra o valor atual: confira e salve de novo.'
          : mensagemDeErroDoImposto(e),
      )
    } finally {
      ocupado.current = false
    }
  }

  // Dentro do formulário de Configurações, Enter aqui grava só o imposto (não envia o formulário geral).
  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void gravar()
  }

  return (
    <section className="card bloco" aria-label="Imposto">
      <h3>Imposto</h3>
      <GradeFormulario>
        <CampoTexto
          rotulo="Imposto sobre as notas (%)"
          className="num"
          inputMode="decimal"
          value={texto}
          erro={erro}
          disabled={salvar.isPending}
          onChange={(e) => {
            setTexto(e.target.value)
            setErro(null)
          }}
          onKeyDown={aoTeclar}
        />
      </GradeFormulario>
      <div className="ficha-acoes">
        <Botao variante="primario" disabled={salvar.isPending} onClick={() => void gravar()}>
          Salvar
        </Botao>
      </div>
    </section>
  )
}
