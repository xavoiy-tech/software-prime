import { useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { podeInformarCusto } from '@/domain/custos'
import { hoje } from '@/domain/diasUteis'
import type { Perfil } from '@/domain/equipe'
import type { DadosExecutores } from '@/domain/executores'
import type { JobParaFila } from '@/domain/fila'
import { custosDoJob, itensParaCusto, leituraDosCustosFalhou, type OrigemDaGravacao } from '@/domain/job/custosDoJob'
import { chaveDosCustos, informarCusto, useCustosDoJob, voltarAoCalculado } from '@/lib/custos'
import type { JobDoResumoSimples } from '@/lib/jobs'
import { CampoDoCusto } from './CampoDoCusto'
import type { CustosDaLinha } from './LinhaDaEtapa'
import { Campo } from './ResumoDoJob'

interface Entrada {
  job: JobDoResumoSimples
  fila: JobParaFila
  pessoas: DadosExecutores['pessoas']
  perfil: Perfil | null
  /** Executor de cada parte como está na tela agora: a parte trocada e ainda não salva não mostra o custo antigo. */
  executoresNaTela: ReadonlyMap<string, string | null>
}

/**
 * O custo do fornecedor na janela do job (T-85 C): para a coordenação e o financeiro, o custo de cada parte externa
 * concluída (dentro da linha da etapa) e dos serviços sem etapa depois do "Realizado". Quem não pode informar custo
 * nem lê o que está gravado (a RLS também nega). A gravação é na hora, sem esperar o "Salvar" da janela.
 */
export function useCustosDaJanela({ job, fila, pessoas, perfil, executoresNaTela }: Entrada) {
  const qc = useQueryClient()
  // Provisório (T-85 C): coordenação e financeiro informam o custo também aqui, sem depender de poder editar a alocação.
  const podeEditar = podeInformarCusto(perfil)
  const itens = useMemo(() => itensParaCusto(job.orcamento.itens), [job.orcamento.itens])

  const fornecedores = useMemo(() => {
    const ids = new Set<string>()
    for (const e of fila.etapas) for (const p of e.partes) if (p.executorExterno && p.executorId) ids.add(p.executorId)
    return [...ids]
  }, [fila])
  const lidos = useCustosDoJob(job.job.id, fornecedores, podeEditar)

  const calculado = useMemo(() => {
    if (!podeEditar || !lidos.data) return null
    const externos = new Set(pessoas.flatMap((p) => (p.tipo === 'EXT' ? [p.id] : [])))
    const nomes = new Map(pessoas.map((p) => [p.id, p.nome]))
    return custosDoJob({
      fila,
      itens,
      regras: lidos.data.regras,
      gravados: lidos.data.gravados,
      adiantados: lidos.data.adiantados,
      hoje: hoje(),
      externos,
      nomes,
    })
  }, [podeEditar, lidos.data, pessoas, fila, itens])

  async function gravou(gravar: () => Promise<void>) {
    await gravar()
    await qc.invalidateQueries({ queryKey: chaveDosCustos(job.job.id) })
  }

  const aoInformar = (origem: OrigemDaGravacao, centavos: number) => gravou(() => informarCusto(origem, centavos))
  const aoVoltar = (origem: OrigemDaGravacao, valor: { centavos: number; regraId: string | null }) =>
    gravou(() => voltarAoCalculado(origem, valor))

  const daParte = new Map(
    [...(calculado?.partes ?? [])].filter(
      ([parteId]) => executoresNaTela.get(parteId) === executorDaParte(fila, parteId),
    ),
  )
  const naLinha: CustosDaLinha | undefined = calculado ? { daParte, podeEditar, aoInformar, aoVoltar } : undefined

  const servicos = calculado?.servicos ?? []
  const dosServicos =
    servicos.length > 0 ? (
      <Campo rotulo="Custo dos fornecedores">
        <div className="aloc-custos-servicos">
          {servicos.map((s, i) => (
            <div key={s.rotulo + JSON.stringify(s.origem)} className="aloc-custos-servico">
              <span>{s.rotulo}</span>
              <CampoDoCusto
                nome={`Custo de ${s.rotulo}${servicos.filter((o) => o.rotulo === s.rotulo).length > 1 ? ` ${i + 1}` : ''}`}
                custo={s}
                podeEditar={podeEditar}
                aoInformar={(centavos) => aoInformar(s.origem, centavos)}
                aoVoltar={() => (s.voltar ? aoVoltar(s.origem, s.voltar) : Promise.resolve())}
              />
            </div>
          ))}
        </div>
      </Campo>
    ) : null

  const falhou = leituraDosCustosFalhou({ habilitado: podeEditar, erro: lidos.isError })
  // Partes com pagamento em vigor (só quem lê os custos sabe; sem eles fica vazio e o banco recusa desfazer o pago).
  const pagas = useMemo(
    () => new Set((lidos.data?.gravados ?? []).flatMap((g) => (g.pago && g.parteId ? [g.parteId] : []))),
    [lidos.data],
  )
  /** Das pagas, o instante em que cada pagamento foi registrado (o "Desfazer conclusão" compara com a conclusão). */
  const pagasEm = useMemo(
    () =>
      new Map(
        (lidos.data?.gravados ?? []).flatMap((g): [string, string][] =>
          g.pago && g.parteId && g.pagoRegistradoEm ? [[g.parteId, g.pagoRegistradoEm]] : [],
        ),
      ),
    [lidos.data],
  )
  /**
   * Partes com dinheiro pago em vigor: as quitadas e as que tiveram uma parte adiantada (T-198). É o que impede dividir a
   * etapa e trocar ou tirar a parte; a aprovação do pagamento e o "Desfazer conclusão" olham só as quitadas.
   */
  const comDinheiroPago = useMemo(
    () => new Set([...pagas, ...(lidos.data?.adiantados.keys() ?? [])]),
    [pagas, lidos.data],
  )
  return { naLinha, dosServicos, falhou, pagas, pagasEm, comDinheiroPago }
}

function executorDaParte(fila: JobParaFila, parteId: string): string | null | undefined {
  for (const e of fila.etapas) {
    const p = e.partes.find((x) => x.id === parteId)
    if (p) return p.executorId
  }
  return undefined
}
