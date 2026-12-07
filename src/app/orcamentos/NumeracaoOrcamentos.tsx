import { useState } from 'react'
import { Botao, CampoTexto, GradeFormulario, useAviso } from '@/app/ui'
import {
  conferirAjusteDoUltimo,
  mensagemDeErroNumeracao,
  proximoNumeroPrevisto,
  type TipoDeNumero,
} from '@/domain/numeracao'
import { useAjustarNumeracao, useNumeracao } from '@/lib/listaOrcamentos'
import { falhouAoCarregar } from './formulario/carregamento'

/** "Próximo orçamento: N · próximo job: M" ao lado das abas (só coordenação e comercial leem a numeração). */
export function ProximosNumeros() {
  const numeracao = useNumeracao(true)
  if (!numeracao.data) return null
  const n = numeracao.data
  return (
    <span className="nota">
      Próximo orçamento: <b>{proximoNumeroPrevisto(n.ultimo.orcamento, n.livres.orcamento)}</b> · próximo job:{' '}
      <b>{proximoNumeroPrevisto(n.ultimo.job, n.livres.job)}</b>
    </span>
  )
}

type Erros = Partial<Record<TipoDeNumero, string>>

/**
 * Card "Numeração de orçamentos e jobs": a coordenação e o comercial ajustam o último número usado de cada tipo.
 * O valor é conferido antes de gravar (número válido, sem voltar abaixo do maior já usado); o banco confere de novo
 * e guarda quem mudou e quando.
 */
export function NumeracaoOrcamentos() {
  const numeracao = useNumeracao(true)
  const ajustar = useAjustarNumeracao()
  const { avisar } = useAviso()
  // Texto digitado; vazio de edição (undefined) mostra o valor gravado.
  const [digitado, setDigitado] = useState<Partial<Record<TipoDeNumero, string>>>({})
  const [erros, setErros] = useState<Erros>({})

  // Releitura que falha não apaga o número digitado (T-131).
  if (falhouAoCarregar([numeracao])) return <p className="erro">Não foi possível carregar a numeração.</p>
  if (!numeracao.data) return null
  const n = numeracao.data
  const valor = (tipo: TipoDeNumero) => digitado[tipo] ?? String(n.ultimo[tipo])

  function mudar(tipo: TipoDeNumero, texto: string) {
    setDigitado((d) => ({ ...d, [tipo]: texto }))
    setErros((e) => ({ ...e, [tipo]: undefined }))
  }

  async function salvar() {
    const novos: Erros = {}
    const pedidos: { tipo: TipoDeNumero; ultimo: number }[] = []
    // Orçamento antes do job: é a ordem em que o banco trava os contadores.
    for (const tipo of ['orcamento', 'job'] as const) {
      const maiorEmUso = tipo === 'orcamento' ? n.maiorOrcamentoEmUso : null
      const lido = conferirAjusteDoUltimo(valor(tipo), tipo, maiorEmUso)
      if (!lido.ok) novos[tipo] = lido.erro
      else if (lido.valor !== n.ultimo[tipo]) pedidos.push({ tipo, ultimo: lido.valor })
    }
    setErros(novos)
    if (novos.orcamento || novos.job) return
    if (pedidos.length === 0) {
      avisar('A numeração já está assim')
      return
    }
    try {
      await ajustar.mutateAsync(pedidos)
      setDigitado({})
      avisar('Numeração salva')
    } catch (erro) {
      avisar(mensagemDeErroNumeracao(erro))
    }
  }

  return (
    <section className="card bloco">
      <h3>Numeração de orçamentos e jobs</h3>
      <p className="nota">
        O número do orçamento nasce quando ele é criado, e o do job quando o orçamento é aprovado. Ajuste aqui o último
        número usado.
      </p>
      {numeracao.isError && (
        <p className="erro" role="alert">
          Não foi possível atualizar a numeração.
        </p>
      )}
      <GradeFormulario>
        <CampoTexto
          rotulo="Último nº de orçamento usado"
          inputMode="numeric"
          value={valor('orcamento')}
          erro={erros.orcamento}
          onChange={(e) => mudar('orcamento', e.target.value)}
        />
        <CampoTexto
          rotulo="Último nº de job usado"
          inputMode="numeric"
          value={valor('job')}
          erro={erros.job}
          onChange={(e) => mudar('job', e.target.value)}
        />
      </GradeFormulario>
      <div className="acoes-linha">
        <Botao variante="primario" onClick={salvar} disabled={ajustar.isPending}>
          Salvar numeração
        </Botao>
      </div>
    </section>
  )
}
