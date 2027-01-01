import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import { Botao, CaixaMarcar, CampoData, CampoTexto, Janela, useAviso } from '@/app/ui'
import { lerValorPagoAgora, validarBaixaFornecedor } from '@/domain/contasAPagar'
import {
  type GrupoParaPagar,
  MSG_VALORES_MUDARAM,
  servicoComValorAberto,
  servicosDoGrupo,
  soOsServicos,
  textoDeProcessos,
  valoresDoGrupo,
} from '@/domain/contasAPagarDosJobs'
import { type DataISO, hoje } from '@/domain/diasUteis'
import { formatarDecimalBR, paraNumericBanco } from '@/domain/dinheiro'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { chaveDasContasAPagar, registrarAdiantamentoFornecedor, registrarPagamentoFornecedor } from '@/lib/contasAPagar'
import { useFormasPagamentoFornecedor } from '@/lib/externos'

interface Props {
  grupo: GrupoParaPagar
  fornecedor: string
  /** Código da forma de pagamento do cadastro do fornecedor; nulo = não informada. */
  forma: string | null
  aoFechar: () => void
}

const MENSAGEM_PADRAO = 'Não foi possível registrar o pagamento. Tente de novo.'

/**
 * "Pagamento a <fornecedor>" (T-89 C, R6): o grupo inteiro do fornecedor e do vencimento, só com a data do pagamento (no
 * adiantado, T-198, sem vencimento e, com mais de um serviço, nenhum vem marcado: marca-se o que foi pago). A forma
 * vem do cadastro do fornecedor e não há comprovante nem cotação (P-36, T-140). O valor de cada serviço é o que o domínio
 * calculou (ou o informado à mão), menos o que já foi adiantado; o banco confere perfil, fornecedor, parte concluída (ou de
 * tradutor "adiantado"), "ainda não pago" e se o serviço continua como foi lido, e grava o pagamento congelando os custos.
 * Com um só serviço adiantado, "Valor pago agora" abre com o que falta: menor paga uma parte antes, e o resto fica a pagar.
 * Se outra pessoa mexeu antes, a frase do banco aparece aqui e a lista se atualiza; se os valores mudaram por baixo com a
 * janela aberta, ela pede para conferir antes de pagar.
 */
export function JanelaPagamentoAFornecedor({ grupo, fornecedor, forma, aoFechar }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const formas = useFormasPagamentoFornecedor()
  const [data, setData] = useState<string>(() => hoje())
  const [erros, setErros] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(() => new Set())
  /** Nulo = ninguém mexeu: vale o que falta pagar. */
  const [valorDigitado, setValorDigitado] = useState<string | null>(null)

  /** Os valores que a pessoa viu ao abrir (ou na última conferência); nulo = acabou de ver a recusa e a lista nova. */
  const [vistos, setVistos] = useState<string | null>(() => valoresDoGrupo(grupo))

  const escolhe = grupo.vencimento === null && grupo.itens.length > 1
  const aPagar = grupo.vencimento === null && escolhe ? soOsServicos(grupo, marcados) : grupo
  const comValorAberto = servicoComValorAberto(aPagar)
  const textoDoValor = valorDigitado ?? (comValorAberto ? formatarDecimalBR(comValorAberto.valor.centavos, 2) : '')

  function marcar(chave: string, marcado: boolean) {
    const novo = new Set(marcados)
    if (marcado) novo.add(chave)
    else novo.delete(chave)
    setMarcados(novo)
    setValorDigitado(null)
    setErros([])
  }

  const nomeDaForma = forma ? (formas.data?.find((f) => f.codigo === forma)?.nome ?? forma) : null

  async function darBaixa() {
    if (ocupado.current) return
    const leitura = validarBaixaFornecedor({ data, hoje: hoje() })
    if (!leitura.ok) return setErros(leitura.mensagens)
    if (aPagar.itens.length === 0) return setErros(['Escolha ao menos um serviço.'])
    const valor = comValorAberto ? lerValorPagoAgora(textoDoValor, comValorAberto.valor.centavos) : null
    if (valor && !valor.ok) return setErros([valor.mensagem])
    const agora = valoresDoGrupo(grupo)
    if (vistos !== agora) {
      setVistos(agora)
      if (vistos !== null) return setErros([MSG_VALORES_MUDARAM])
    }
    setErros([])
    ocupado.current = true
    setGravando(true)
    try {
      const servicos = servicosDoGrupo(aPagar)
      if (valor?.tipo === 'adiantamento') {
        const [s] = servicos
        await registrarAdiantamentoFornecedor({
          parteId: s.origem.parteId ?? '',
          data: leitura.data,
          centavos: valor.centavos,
          jaAdiantado: s.adiantado,
          versao: s.versao ?? '',
        })
      } else {
        await registrarPagamentoFornecedor(
          grupo.fornecedorId,
          leitura.data as DataISO,
          servicos.map((s) => ({
            parteId: s.origem.parteId,
            destinoId: s.origem.destinoId,
            profissionalId: s.origem.profissionalId,
            valor: paraNumericBanco(s.centavos, 2),
            adiantado: s.adiantado > 0 ? paraNumericBanco(s.adiantado, 2) : undefined,
            versao: s.versao ?? undefined,
            regraId: s.regraId ?? undefined,
            vencimento: s.vencimento ?? undefined,
          })),
        )
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
        qc.invalidateQueries({ queryKey: ['jobs', 'custos'] }),
      ])
      avisar('Pagamento registrado')
      aoFechar()
    } catch (e) {
      setErros([e instanceof Error ? e.message : MENSAGEM_PADRAO])
      // A recusa quase sempre quer dizer que outra pessoa mexeu antes: a lista se atualiza, com os jobs e as partes (T-198:
      // o serviço pode ter sido dividido depois da leitura). O valor digitado fica como está.
      setVistos(null)
      await Promise.all([
        qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
        qc.invalidateQueries({ queryKey: ['jobs'] }),
      ])
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={`Pagamento a ${fornecedor}`}>
      <fieldset disabled={gravando} className="ficha-campos">
        <p className="nota">
          {textoDeProcessos(aPagar.itens.length)} · {formatarDinheiro(aPagar.total.centavos, 'BRL')}
          {grupo.vencimento !== null && ` · vence ${formatarData(grupo.vencimento)}`}
        </p>
        <Campo rotulo={grupo.itens.length === 1 ? 'Serviço' : 'Serviços'}>
          {grupo.itens.map((i) => {
            const adiantado = i.naTela.textoAdiantado
            const texto = `${i.jobRotulo} · ${i.processo} · ${adiantado || formatarDinheiro(i.valor.centavos, 'BRL')}`
            return escolhe ? (
              <CaixaMarcar
                key={i.chave}
                rotulo={texto}
                checked={marcados.has(i.chave)}
                onChange={(e) => marcar(i.chave, e.target.checked)}
              />
            ) : (
              <span key={i.chave} className="linha-celula">
                {texto}
              </span>
            )
          })}
        </Campo>
        <div className="grade-form">
          {comValorAberto && (
            <CampoTexto
              rotulo="Valor pago agora (R$)"
              inputMode="decimal"
              autoComplete="off"
              value={textoDoValor}
              onChange={(e) => {
                setValorDigitado(e.target.value)
                setErros([])
              }}
            />
          )}
          <CampoData rotulo="Data do pagamento" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} />
          <Campo rotulo="Forma de pagamento">{nomeDaForma ?? 'Não informada no cadastro'}</Campo>
        </div>
        {erros.length > 0 && (
          <div role="alert">
            {erros.map((m) => (
              <p key={m} className="erro">
                {m}
              </p>
            ))}
          </div>
        )}
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao variante="primario" disabled={gravando} onClick={() => void darBaixa()}>
            Dar baixa
          </Botao>
        </div>
      </fieldset>
    </Janela>
  )
}
