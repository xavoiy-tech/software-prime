import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, CampoData, CampoTexto, useAviso } from '@/app/ui'
import { hoje } from '@/domain/diasUteis'
import { deNumericBanco, formatarDecimalBR, simboloMoeda } from '@/domain/dinheiro'
import type { Perfil } from '@/domain/equipe'
import { montarAprovacao } from '@/domain/job/aprovacao'
import {
  aceitaHoraNoPrazo,
  bloqueioDaAprovacao,
  opcoesParaEscolher,
  podeAprovar,
  prazoDaAprovacao,
} from '@/domain/job/botaoAprovar'
import { type DadosDoJobCriado, dadosDoJobCriado } from '@/domain/job/jobCriado'
import { aprovacaoSemCobranca, podeAprovarSemCobranca, ROTULO_APROVAR_SEM_COBRANCA } from '@/domain/job/semCobranca'
import type { CalculoDoOrcamento } from '@/domain/orcamento/calculo'
import type { OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { opcoesAtivas } from '@/domain/orcamento/item'
import { conferirNaAprovacao } from '@/domain/orcamento/parcelasDoOrcamento'
import type { PrazoTipo } from '@/domain/prazo-orcamento'
import { aprovarOrcamento, type JobCriado, useDadosParaEtapas } from '@/lib/aprovacao'
import { ErroDoOrcamento } from '@/lib/orcamentoFuncoes'
import type { CadastrosDoFormulario } from './formulario/ProvedorDoFormulario'

interface Props {
  orcamento: OrcamentoGravavel
  calculo: CalculoDoOrcamento
  cadastros: Omit<CadastrosDoFormulario, 'cliente'>
  perfil: Perfil | null
  /** Depois de aprovar: a janela recarrega o orçamento (agora com job). Devolve a promessa da recarga. */
  aoConcluir: () => void | Promise<void>
  /** Outra pessoa alterou antes: a janela oferece recarregar. */
  aoConflito: (mensagem: string) => void
  /**
   * Recebe o job criado e o que a janela "Job criado" (T-65) mostra: pasta, nomes ORG e observações. Sem ele, só
   * aparece o aviso curto "Job N criado".
   * Quando é chamado, o job JÁ foi criado no banco: não desfaz nada e erros daqui não contam como falha da aprovação.
   */
  aoAprovado?: (job: JobCriado, dados: DadosDoJobCriado) => void
  /**
   * Orçamento interno do trabalho sem cobrança (T-120): o botão aparece sem passar por "Aguardando aprovação", o valor
   * é sempre R$ 0,00 e não há mínimo do cliente. O resto (etapas, executor, prazo) é a aprovação de sempre.
   */
  semCobranca?: boolean
}

type Fase = { tipo: 'fechado' } | { tipo: 'opcao' } | { tipo: 'prazo'; indice: number | null }

/**
 * Botão "Aprovado" do orçamento enviado (N-32): bloqueia pelo que falta (consultor, valor do fornecedor, serviço),
 * pergunta a opção quando há mais de uma, pede o prazo quando a opção escolhida não tem e chama a aprovação.
 * As regras estão em `src/domain/job/`; o banco confere tudo de novo.
 */
export function BotaoAprovar({
  orcamento: orc,
  calculo,
  cadastros: cad,
  perfil,
  aoConcluir,
  aoConflito,
  aoAprovado,
  semCobranca = false,
}: Props) {
  const { avisar, avisarErro } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [fase, setFase] = useState<Fase>({ tipo: 'fechado' })
  const [dataDigitada, setDataDigitada] = useState('')
  const [horaDigitada, setHoraDigitada] = useState('')
  const visivel = semCobranca
    ? podeAprovarSemCobranca({
        jobOriginalId: orc.jobOriginalId,
        temJob: false,
        arquivado: orc.marcos.arquivadoEm !== null,
        perfil,
      })
    : podeAprovar(calculo.status, perfil)
  const dados = useDadosParaEtapas(visivel)

  if (!visivel) return null

  const total = calculo.total
  const opcoes = total && !semCobranca ? opcoesParaEscolher(calculo.itens, orc.comOpcoes, total) : []
  const comOpcoes = !semCobranca && opcoesAtivas(orc.comOpcoes, calculo.itens, orc.opcoesPorServico)

  function fechar() {
    setFase({ tipo: 'fechado' })
    setDataDigitada('')
    setHoraDigitada('')
  }

  const oQueBloqueia = (indiceDaOpcao: number | null) =>
    bloqueioDaAprovacao({
      consultorId: orc.consultorId,
      itens: calculo.itens,
      comOpcoes: orc.comOpcoes,
      opcoesPorServico: orc.opcoesPorServico,
      indiceDaOpcao,
      catalogo: cad.catalogo,
    })

  function aoClicar() {
    setErro(null)
    if (dados.isError) {
      setErro('Não foi possível carregar os dados para aprovar. Tente de novo.')
      void dados.refetch()
      return
    }
    if (!total && !semCobranca) {
      setErro('Não foi possível calcular os valores. Reabra o orçamento e tente de novo.')
      return
    }
    if (comOpcoes) {
      // O resto (valor do fornecedor etc.) é conferido só na opção escolhida.
      const bloqueio = oQueBloqueia(null)
      if (bloqueio) {
        setErro(bloqueio)
        return
      }
      setFase({ tipo: 'opcao' })
      return
    }
    void tentar(null, null)
  }

  async function tentar(indice: number | null, prazo: { data: string; hora: string } | null) {
    if (ocupado.current || (!total && !semCobranca)) return
    if (!dados.data) {
      setErro(
        dados.isError
          ? 'Não foi possível carregar os dados para aprovar. Tente de novo.'
          : 'Ainda carregando. Tente de novo em instantes.',
      )
      if (dados.isError) void dados.refetch()
      return
    }
    const bloqueio = oQueBloqueia(indice)
    if (bloqueio) {
      fechar()
      setErro(bloqueio)
      return
    }
    const dataAprovacao = hoje()
    let prazoInformado = null
    if (prazo) {
      const p = prazoDaAprovacao(orc.prazoTipo, prazo, dataAprovacao, cad.parametros.prazo, cad.calendario)
      if (!p.ok) {
        setErro(p.mensagem)
        return
      }
      prazoInformado = p.prazo
    }
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      const entrada = {
        orc,
        indiceDaOpcao: indice,
        catalogo: cad.catalogo,
        idiomas: dados.data.idiomas,
        tiposEtapa: dados.data.tiposEtapa,
        fornecedoresAtivos: new Set(cad.pessoas.filter((p) => p.ativo).map((p) => p.id)),
        dataAprovacao,
        cal: cad.calendario,
        parametros: cad.parametros.prazo,
        prazoInformado,
      }
      // O trabalho sem cobrança aprova com R$ 0,00 e sem mínimo; o total calculado não entra.
      // (sem o total só chega aqui o trabalho sem cobrança: o orçamento comum sai antes, no começo de `tentar`)
      const r = semCobranca || !total ? aprovacaoSemCobranca(entrada) : montarAprovacao({ ...entrada, total })
      if (!r.ok) {
        // A opção não tem prazo: pede o prazo e chama de novo.
        setFase({ tipo: 'prazo', indice })
        return
      }
      // Parcelas combinadas (T-83 B5, P-49): confere com o valor que vai ser enviado, antes de gastar o número do job.
      const condicao = cad.condicoes.find((c) => c.codigo === orc.condicaoPagamento)
      const parcelas = conferirNaAprovacao({
        combinadas: orc.parcelas,
        valorAprovado: deNumericBanco(r.envio.p_valor, 2) ?? 0,
        condicao: { modo: condicao?.modo ?? 'antecipado', parcelasDias: condicao?.parcelasDias ?? null },
        clientePessoaFisica: cad.clientes.find((c) => c.id === orc.clienteId)?.tipo === 'pf',
      })
      if (!parcelas.ok) {
        fechar()
        setErro(parcelas.mensagem)
        return
      }
      const job = await aprovarOrcamento(r.envio)
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      void qc.invalidateQueries({ queryKey: ['jobs'] })
      fechar()
      avisar(`Job ${job.numero} criado`)
      // O job já existe aqui: erro daqui em diante não pode virar "não foi possível aprovar".
      // Primeiro a recarga, depois a "Job criado": recarregar recria a janela do orçamento, que abriria por cima dela
      // (T-192). A janela que abre por último fica na frente.
      try {
        await aoConcluir()
      } catch {
        avisarErro('O job foi criado, mas o orçamento não recarregou. Feche e abra de novo.')
      }
      try {
        const cliente = cad.clientes.find((c) => c.id === orc.clienteId)?.nome ?? null
        aoAprovado?.(job, dadosDoJobCriado(job.numero, orc, cliente, indice))
      } catch {
        avisarErro('O job foi criado, mas a janela de conferência não abriu.')
      }
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível aprovar. Tente de novo.'
      if (e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa) aoConflito(mensagem)
      else setErro(mensagem)
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  const moeda = total ? simboloMoeda(total.moeda) : 'R$'
  return (
    <>
      {fase.tipo === 'opcao' && (
        <fieldset className="orc-faixa" disabled={gravando} style={{ flexBasis: '100%' }}>
          <legend className="so-leitor">Opção aprovada</legend>
          <div style={{ flex: 1 }}>
            <p>
              <b>Qual opção o cliente aprovou?</b> Só a opção escolhida vira job.
            </p>
            {opcoes.map((o) => (
              <Botao
                key={o.indice}
                style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: 6 }}
                onClick={() => void tentar(o.indice, null)}
              >
                <span>{o.rotulo}</span>
                <span>
                  {moeda} {formatarDecimalBR(o.valor, 2)}
                </span>
              </Botao>
            ))}
          </div>
          <Botao tamanho="pequeno" onClick={fechar}>
            Cancelar
          </Botao>
        </fieldset>
      )}
      {fase.tipo === 'prazo' && (
        <fieldset className="orc-faixa" disabled={gravando} style={{ flexBasis: '100%' }}>
          <legend className="so-leitor">Prazo do job</legend>
          <div style={{ flex: 1 }}>
            <p>
              <b>Esta opção não tem prazo.</b> Informe o prazo do job
              {orc.prazoTipo === 'ideal' ? ' (prazo ideal)' : orc.prazoTipo === 'fatal' ? ' (prazo fatal)' : ''}.
            </p>
            <CampoData rotulo="Prazo" value={dataDigitada} onChange={(e) => setDataDigitada(e.target.value)} />
            {aceitaHoraNoPrazo(orc.prazoTipo as PrazoTipo | null) && (
              <CampoTexto
                rotulo="Horário (opcional, ex.: 14:30)"
                value={horaDigitada}
                maxLength={5}
                onChange={(e) => setHoraDigitada(e.target.value)}
              />
            )}
          </div>
          <Botao tamanho="pequeno" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao
            tamanho="pequeno"
            variante="primario"
            onClick={() => void tentar(fase.indice, { data: dataDigitada, hora: horaDigitada })}
          >
            Aprovar
          </Botao>
        </fieldset>
      )}
      {erro && (
        <p className="erro" role="alert" style={{ flexBasis: '100%' }}>
          {erro}
        </p>
      )}
      <Botao variante="primario" disabled={gravando || fase.tipo !== 'fechado' || dados.isPending} onClick={aoClicar}>
        {semCobranca ? ROTULO_APROVAR_SEM_COBRANCA : 'Aprovado'}
      </Botao>
    </>
  )
}
