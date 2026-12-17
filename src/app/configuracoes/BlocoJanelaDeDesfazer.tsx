import { type KeyboardEvent, useRef, useState } from 'react'
import { Botao, CampoTexto, GradeFormulario, useAviso } from '@/app/ui'
import { lerJanelaDeDesfazer } from '@/domain/configuracao'
import { mensagemDeErroDaJanelaDeDesfazer, useSalvarJanelaDeDesfazer } from '@/lib/configuracao'

/**
 * Bloco "Desfazer conclusão" (T-181): quantos segundos o executor tem para desfazer um serviço que concluiu por engano.
 * Depois disso, só a coordenação desfaz. Tem o próprio "Salvar", fora do salvamento geral de Configurações (como o
 * imposto), para nunca gravar pela metade. O banco confere de novo (`salvar_janela_desfazer_conclusao`).
 */
export function BlocoJanelaDeDesfazer({ atual }: { /** Segundos gravados. */ atual: number }) {
  const salvar = useSalvarJanelaDeDesfazer()
  const { avisar } = useAviso()
  const [texto, setTexto] = useState(() => String(atual))
  const [erro, setErro] = useState<string | null>(null)
  // O valor que a tela mostra como gravado; o banco recusa se outra pessoa gravou outro depois.
  const [lido, setLido] = useState(atual)
  const ocupado = useRef(false)

  // A configuração foi relida com outro valor: o campo passa a mostrar o atual e o próximo "Salvar" parte dele.
  const [visto, setVisto] = useState(atual)
  if (atual !== visto) {
    setVisto(atual)
    setLido(atual)
    setTexto(String(atual))
  }

  async function gravar() {
    if (ocupado.current) return
    const leitura = lerJanelaDeDesfazer(texto)
    if (!leitura.ok) {
      setErro(leitura.mensagem)
      return
    }
    setErro(null)
    setTexto(String(leitura.segundos))
    if (leitura.segundos === lido) return
    ocupado.current = true
    try {
      await salvar.mutateAsync({ segundos: leitura.segundos, anterior: lido })
      setLido(leitura.segundos)
      avisar('Tempo para desfazer salvo')
    } catch (e) {
      setErro(
        (e as { code?: string } | null)?.code === 'PT409'
          ? 'O tempo foi alterado por outra pessoa. O campo mostra o valor atual: confira e salve de novo.'
          : mensagemDeErroDaJanelaDeDesfazer(e),
      )
    } finally {
      ocupado.current = false
    }
  }

  // Dentro do formulário de Configurações, Enter aqui grava só este tempo (não envia o formulário geral).
  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void gravar()
  }

  return (
    <section className="card bloco" aria-label="Desfazer conclusão">
      <h3>Desfazer conclusão</h3>
      <GradeFormulario>
        <CampoTexto
          rotulo="Tempo para o executor desfazer uma conclusão (em segundos)"
          className="num"
          inputMode="numeric"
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
      <p className="nota-celula">Depois desse tempo, só a coordenação desfaz. De 10 segundos a 10 minutos (600).</p>
      <div className="ficha-acoes">
        <Botao variante="primario" disabled={salvar.isPending} onClick={() => void gravar()}>
          Salvar
        </Botao>
      </div>
    </section>
  )
}
