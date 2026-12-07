import type { Ref } from 'react'
import { Botao, CaixaMarcar, CampoTexto } from '@/app/ui'
import { formatarDataCurta } from '@/domain/formato'
import { textoDoHistoricoDePrazo } from '@/domain/job/standby'
import type { JobDoResumo } from '@/lib/jobs'

interface Props {
  ref?: Ref<HTMLElement>
  /** Coordenação em job em andamento; senão, só leitura. */
  editavel: boolean
  marcado: boolean
  motivo: string
  erroMotivo: string | null
  /** Motivo do período aberto, para a leitura sem campos. */
  motivoGravado: string | null
  /** Linhas de `informacoesDoStandBy`. */
  informacoes: readonly string[]
  erroDoCalendario: string | null
  /** O que o botão "Prorrogar" faria; nulo = sem botão. */
  prorrogacao: { dias: number; para: string } | null
  historico: JobDoResumo['historicoDePrazo']
  gravando: boolean
  aoMarcar: (marcado: boolean) => void
  aoMotivo: (motivo: string) => void
  aoProrrogar: () => void
}

/**
 * Stand by na janela do job (T-73, R1, R8, R9): caixa, motivo, desde quando e quantos dias, "Prorrogar prazo" e o
 * registro das mudanças de prazo. Caixa e motivo só valem no "Salvar"; "Prorrogar" vale na hora.
 */
export function BlocoStandBy(props: Props) {
  const { editavel, motivoGravado, informacoes, erroDoCalendario, prorrogacao, historico } = props
  const temRegistro = historico.some((l) => textoDoHistoricoDePrazo(l) !== null)
  if (!editavel && !motivoGravado && informacoes.length === 0 && !erroDoCalendario && !temRegistro) return null

  return (
    <section className="aloc-standby" aria-label="Stand by" ref={props.ref}>
      {editavel ? (
        <div className="aloc-standby-linha">
          <CaixaMarcar
            rotulo="Deixar job em stand by"
            checked={props.marcado}
            disabled={props.gravando}
            onChange={(e) => props.aoMarcar(e.target.checked)}
          />
          <CampoTexto
            rotulo="Motivo do stand by"
            value={props.motivo}
            erro={props.erroMotivo}
            disabled={!props.marcado || props.gravando}
            onChange={(e) => props.aoMotivo(e.target.value)}
          />
        </div>
      ) : (
        motivoGravado && <p className="nota-celula">Motivo do stand by: {motivoGravado}</p>
      )}

      {informacoes.length > 0 && (
        <div className="nota-celula">
          {informacoes.map((linha) => (
            <span key={linha} className="linha-celula">
              {linha}
            </span>
          ))}
        </div>
      )}

      {erroDoCalendario && (
        <p className="erro" role="alert">
          {erroDoCalendario}
        </p>
      )}

      {prorrogacao && (
        <Botao tamanho="pequeno" disabled={props.gravando} onClick={props.aoProrrogar}>
          Prorrogar prazo em {prorrogacao.dias} d.u. → {formatarDataCurta(prorrogacao.para)}
        </Botao>
      )}

      <RegistroDePrazo linhas={historico} />
    </section>
  )
}

/** "Prazo alterado de 02/12 para 08/12 em 08/12 · stand by de 4 dias úteis" (janela e resumo do job). */
export function RegistroDePrazo({ linhas }: { linhas: JobDoResumo['historicoDePrazo'] }) {
  const frases = linhas.flatMap((l) => {
    const texto = textoDoHistoricoDePrazo(l)
    return texto ? [{ id: l.id, texto }] : []
  })
  if (frases.length === 0) return null
  return (
    <div className="nota-celula">
      {frases.map((f) => (
        <span key={f.id} className="linha-celula">
          {f.texto}
        </span>
      ))}
    </div>
  )
}
