import { Fragment } from 'react'
import { Botao, CaixaMarcar, EtiquetaEtapa } from '@/app/ui'
import { type ListaExecutores, rotuloExecutor } from '@/domain/executores'
import { type LinhaDaAlocacao, type LinhaDaParte, NOTA_REVISOR_FINALIZA } from '@/domain/job/alocacao'
import type { CaixaDeConclusao } from '@/domain/job/conclusao'
import type { CampoDePalavra, PalavrasDigitadas } from '@/domain/job/meusServicos'
import { PalavrasDaConclusao } from './PalavrasDaConclusao'

export interface AcoesDaLinha {
  aoExecutor: (parteId: string, executorId: string | null) => void
  aoPrazo: (parteId: string, prazo: string | null) => void
  aoHora: (parteId: string, hora: string | null) => void
  aoMover: (etapaId: string, direcao: -1 | 1) => void
  aoRevisorFinaliza: (etapaId: string, valor: boolean) => void
  aoParalela: (etapaId: string, valor: boolean) => void
}

/** Caixas "concluído" e palavras da etapa (T-72): tudo calculado em `conclusao.ts`. */
export interface ConclusaoDaLinha {
  /** Por id da parte. */
  caixas: ReadonlyMap<string, CaixaDeConclusao>
  /** Caixa da etapa dividida; nula na etapa sem divisão. */
  daEtapa: CaixaDeConclusao | null
  /** Campos de palavras, por id da parte. */
  campos: ReadonlyMap<string, readonly CampoDePalavra[]>
  digitado: PalavrasDigitadas
  comErro: string | null
  gravando: boolean
  aoMarcar: (parteId: string, marcada: boolean) => void
  aoDigitar: (chave: string, texto: string) => void
}

interface Props extends AcoesDaLinha {
  linha: LinhaDaAlocacao
  /** Nome do idioma do destino, quando a linha mostra o destino. */
  destino: string | null
  /** Lista de executores de cada parte (por id da parte). */
  listas: ReadonlyMap<string, ListaExecutores>
  /** Frase de `msgSemFornecedor`, quando a tradução não tem fornecedor no par. */
  semFornecedor: string | null
  /** Erros de validação, por id da parte. */
  erros: ReadonlyMap<string, string>
  editavel: boolean
  conclusao: ConclusaoDaLinha
}

const SITUACAO: Record<LinhaDaParte['situacao'], string> = {
  concluida: 'concluída',
  em_andamento: 'em andamento',
  pausado: 'pausada',
  disponivel: '',
}

/**
 * Uma etapa da janela do job (R6, R7, R10-R12 da T-70): caixa "concluído", sigla, executor, prazo e hora; etapa
 * dividida com uma sublinha por parte. O que aparece e o que pode ser mexido vem pronto de `linhasDaAlocacao` e das
 * regras de conclusão (T-72).
 */
export function LinhaDaEtapa({ linha, destino, listas, semFornecedor, erros, editavel, conclusao, ...acoes }: Props) {
  const sigla = linha.etapaCod
  const notas = [
    linha.rotuloRodada.replace(/^ · /, ''),
    destino,
    linha.palavrasTexto,
    linha.contagemTexto,
    linha.concluida ? 'concluída' : null,
  ].filter(Boolean)
  const mostraOrdem = editavel && (linha.podeSubir || linha.podeDescer)
  const caixas = linha.mostraRevisorFinaliza || linha.mostraRevisaoParalela

  const cabeca = (
    <span className="aloc-etapa">
      <EtiquetaEtapa sigla={sigla} />
      {notas.length > 0 && <span className="nota-celula">{notas.join(' · ')}</span>}
    </span>
  )

  const ordem = (
    <span className="acoes-linha">
      {mostraOrdem && (
        <>
          <Botao
            tamanho="linha"
            disabled={!linha.podeSubir}
            aria-label={`Subir ${sigla}`}
            title="Mudar a ordem: subir"
            onClick={() => acoes.aoMover(linha.id, -1)}
          >
            ↑
          </Botao>
          <Botao
            tamanho="linha"
            disabled={!linha.podeDescer}
            aria-label={`Descer ${sigla}`}
            title="Mudar a ordem: descer"
            onClick={() => acoes.aoMover(linha.id, 1)}
          >
            ↓
          </Botao>
        </>
      )}
    </span>
  )

  const caixaDe = (parteId: string, rotulo: string) => {
    const caixa = conclusao.caixas.get(parteId)
    if (!caixa) return <span />
    return (
      <Caixa
        caixa={caixa}
        rotulo={rotulo}
        desligada={conclusao.gravando}
        aoMarcar={(v) => conclusao.aoMarcar(parteId, v)}
      />
    )
  }

  const palavrasDe = (p: LinhaDaParte) => (
    <PalavrasDaConclusao
      servico={p.rotulo ? `${sigla} ${p.rotulo}` : sigla}
      sigla={sigla}
      campos={conclusao.campos.get(p.id) ?? []}
      digitado={conclusao.digitado}
      comErro={conclusao.comErro}
      desligado={conclusao.gravando}
      aoDigitar={conclusao.aoDigitar}
    />
  )

  return (
    <li className="aloc-item">
      {linha.dividida ? (
        <>
          <div className="aloc-linha">
            {conclusao.daEtapa ? (
              <Caixa caixa={conclusao.daEtapa} rotulo={`${conclusao.daEtapa.dica}: ${sigla}`} />
            ) : (
              <span />
            )}
            {cabeca}
            {linha.partes.length > 1 && (
              <span className="nota-celula aloc-resto">Dividida em {linha.partes.length} partes</span>
            )}
          </div>
          {linha.partes.map((p) => (
            <Fragment key={p.id}>
              <div className="aloc-linha aloc-parte">
                {caixaDe(p.id, `Concluído: ${sigla} ${p.rotulo}`)}
                <span className="aloc-etapa">
                  <span>{p.rotulo}</span>
                  {SITUACAO[p.situacao] && <span className="nota-celula">{SITUACAO[p.situacao]}</span>}
                </span>
                <CamposDaParte
                  parte={p}
                  sigla={sigla}
                  lista={listas.get(p.id)}
                  editavel={editavel}
                  travado={linha.executorTravadoPeloRevisor}
                  erro={erros.get(p.id) ?? null}
                  acoes={acoes}
                />
                <span />
              </div>
              {palavrasDe(p)}
            </Fragment>
          ))}
        </>
      ) : (
        linha.partes.map((p) => (
          <Fragment key={p.id}>
            <div className="aloc-linha">
              {caixaDe(p.id, `Concluído: ${sigla}`)}
              {cabeca}
              <CamposDaParte
                parte={p}
                sigla={sigla}
                lista={listas.get(p.id)}
                editavel={editavel}
                travado={linha.executorTravadoPeloRevisor}
                erro={erros.get(p.id) ?? null}
                acoes={acoes}
              />
              {ordem}
            </div>
            {palavrasDe(p)}
          </Fragment>
        ))
      )}

      {(caixas || linha.executorTravadoPeloRevisor || semFornecedor) && (
        <div className="aloc-extra">
          {linha.mostraRevisorFinaliza && (
            <CaixaMarcar
              rotulo="O revisor também finaliza (FIN)"
              checked={linha.revisorFinaliza}
              disabled={!editavel}
              onChange={(e) => acoes.aoRevisorFinaliza(linha.id, e.target.checked)}
            />
          )}
          {linha.mostraRevisaoParalela && (
            <CaixaMarcar
              rotulo="Revisão em paralelo com a tradução (TRD/REV)"
              checked={linha.revisaoParalela}
              disabled={!editavel}
              onChange={(e) => acoes.aoParalela(linha.id, e.target.checked)}
            />
          )}
          {linha.executorTravadoPeloRevisor && <span className="nota-celula">{NOTA_REVISOR_FINALIZA}</span>}
          {semFornecedor && <span className="nota-celula aviso-texto">{semFornecedor}</span>}
        </div>
      )}
    </li>
  )
}

/** A caixa "concluído". Sem `aoMarcar` (etapa dividida) nunca se clica. A dica explica quem marca (R3). */
function Caixa({
  caixa,
  rotulo,
  desligada = false,
  aoMarcar,
}: {
  caixa: CaixaDeConclusao
  rotulo: string
  desligada?: boolean
  aoMarcar?: (marcada: boolean) => void
}) {
  return (
    <span className="aloc-ok" title={caixa.dica}>
      <input
        type="checkbox"
        aria-label={rotulo}
        title={caixa.dica}
        checked={caixa.marcada}
        disabled={!caixa.habilitada || desligada}
        onChange={(e) => aoMarcar?.(e.target.checked)}
      />
    </span>
  )
}

function CamposDaParte({
  parte,
  sigla,
  lista,
  editavel,
  travado,
  erro,
  acoes,
}: {
  parte: LinhaDaParte
  sigla: string
  lista: ListaExecutores | undefined
  editavel: boolean
  travado: boolean
  erro: string | null
  acoes: AcoesDaLinha
}) {
  const nome = parte.rotulo ? `${sigla} ${parte.rotulo}` : sigla
  const idErro = `erro-${parte.id}`
  return (
    <>
      <select
        className="aloc-campo"
        aria-label={`Executor de ${nome}`}
        value={parte.executorId ?? ''}
        disabled={!editavel || travado}
        onChange={(e) => acoes.aoExecutor(parte.id, e.target.value || null)}
      >
        <option value="">— sem executor —</option>
        {lista?.grupos.map((g) => (
          <optgroup key={g.tipo} label={g.rotulo}>
            {g.pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.ativo ? rotuloExecutor(p) : `${rotuloExecutor(p)} (desativado)`}
              </option>
            ))}
          </optgroup>
        ))}
        {lista?.atualDesconhecido && <option value={lista.atualDesconhecido}>Executor não encontrado</option>}
      </select>
      <input
        type="date"
        className="aloc-campo"
        aria-label={`Prazo de ${nome}`}
        value={parte.prazo ?? ''}
        disabled={!editavel}
        onChange={(e) => acoes.aoPrazo(parte.id, e.target.value || null)}
      />
      <span className="aloc-hora">
        <input
          type="time"
          className="aloc-campo"
          aria-label={`Hora de ${nome}`}
          value={parte.hora ?? ''}
          disabled={!editavel}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? idErro : undefined}
          onChange={(e) => acoes.aoHora(parte.id, e.target.value || null)}
        />
        {erro && (
          <span className="campo-erro" id={idErro}>
            {erro}
          </span>
        )}
      </span>
    </>
  )
}
