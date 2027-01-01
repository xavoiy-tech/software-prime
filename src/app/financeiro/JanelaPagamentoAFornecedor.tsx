import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import { Botao, CaixaMarcar, CampoData, Janela, useAviso } from '@/app/ui'
import { validarBaixaFornecedor } from '@/domain/contasAPagar'
import { type GrupoParaPagar, semOsServicos, servicosDoGrupo, textoDeProcessos } from '@/domain/contasAPagarDosJobs'
import { type DataISO, hoje } from '@/domain/diasUteis'
import { paraNumericBanco } from '@/domain/dinheiro'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import { chaveDasContasAPagar, registrarPagamentoFornecedor } from '@/lib/contasAPagar'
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
 * adiantado, T-198, sem vencimento e com cada serviço podendo ser desmarcado, para registrar só o que foi pago). A forma
 * vem do cadastro do fornecedor e não há comprovante nem cotação (P-36, T-140). O valor de cada serviço é o que o domínio
 * calculou (ou o informado à mão); o banco confere perfil, fornecedor, parte concluída (ou de tradutor
 * "adiantado") e "ainda não pago" e grava o
 * pagamento congelando os custos. Se outra pessoa mexeu antes, a frase do banco aparece aqui e a lista se atualiza.
 */
export function JanelaPagamentoAFornecedor({ grupo, fornecedor, forma, aoFechar }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const formas = useFormasPagamentoFornecedor()
  const [data, setData] = useState<string>(() => hoje())
  const [erros, setErros] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)
  const [desmarcados, setDesmarcados] = useState<ReadonlySet<string>>(() => new Set())

  const aPagar = grupo.vencimento === null ? semOsServicos(grupo, desmarcados) : grupo
  const escolhe = grupo.vencimento === null && grupo.itens.length > 1

  function marcar(chave: string, marcado: boolean) {
    const novo = new Set(desmarcados)
    if (marcado) novo.delete(chave)
    else novo.add(chave)
    setDesmarcados(novo)
    setErros([])
  }

  const nomeDaForma = forma ? (formas.data?.find((f) => f.codigo === forma)?.nome ?? forma) : null

  async function darBaixa() {
    if (ocupado.current) return
    const leitura = validarBaixaFornecedor({ data, hoje: hoje() })
    if (!leitura.ok) return setErros(leitura.mensagens)
    if (aPagar.itens.length === 0) return setErros(['Escolha ao menos um serviço.'])
    setErros([])
    ocupado.current = true
    setGravando(true)
    try {
      await registrarPagamentoFornecedor(
        grupo.fornecedorId,
        leitura.data as DataISO,
        servicosDoGrupo(aPagar).map((s) => ({
          parteId: s.origem.parteId,
          destinoId: s.origem.destinoId,
          profissionalId: s.origem.profissionalId,
          valor: paraNumericBanco(s.centavos, 2),
          regraId: s.regraId ?? undefined,
          vencimento: s.vencimento ?? undefined,
        })),
      )
      await Promise.all([
        qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
        qc.invalidateQueries({ queryKey: ['jobs', 'custos'] }),
      ])
      avisar('Pagamento registrado')
      aoFechar()
    } catch (e) {
      setErros([e instanceof Error ? e.message : MENSAGEM_PADRAO])
      // A recusa quase sempre quer dizer que outra pessoa mexeu antes: a lista se atualiza.
      await qc.invalidateQueries({ queryKey: chaveDasContasAPagar })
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
            const texto = `${i.jobRotulo} · ${i.processo} · ${formatarDinheiro(i.valor.centavos, 'BRL')}`
            return escolhe ? (
              <CaixaMarcar
                key={i.chave}
                rotulo={texto}
                checked={!desmarcados.has(i.chave)}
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
