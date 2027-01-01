import { Fragment, type InputHTMLAttributes, type ReactNode, useState } from 'react'
import { Botao, CaixaMarcar, EtiquetaEtapa } from '@/app/ui'
import { type ListaExecutores, rotuloExecutor } from '@/domain/executores'
import type { LinhaDaAlocacao, LinhaDaParte } from '@/domain/job/alocacao'
import type { CaixaDeConclusao } from '@/domain/job/conclusao'
import {
  BOTAO_DESFAZER_CORRECAO,
  BOTAO_PEDIR_CORRECAO,
  type BotoesDeCorrecao,
  CONFIRMAR_DESFAZER_CORRECAO,
  CONFIRMAR_PEDIR_CORRECAO,
  CONFIRMAR_PEDIR_CORRECAO_SERVICO_INTEIRO,
  DICA_DESFAZER_CORRECAO,
  DICA_PEDIR_CORRECAO,
  DICA_PEDIR_CORRECAO_SERVICO_INTEIRO,
} from '@/domain/job/correcao'
import type { CustoNaTela, OrigemDaGravacao } from '@/domain/job/custosDoJob'
import type { DesfazerDaParte } from '@/domain/job/desfazerConclusao'
import type { CampoDePalavra, PalavrasDigitadas } from '@/domain/job/meusServicos'
import { BotaoDeCorrecao } from './BotaoDeCorrecao'
import { CampoDoCusto } from './CampoDoCusto'
import { PalavrasDaConclusao } from './PalavrasDaConclusao'

export interface AcoesDaLinha {
  aoExecutor: (parteId: string, executorId: string | null) => void
  aoPrazo: (parteId: string, prazo: string | null) => void
  aoHora: (parteId: string, hora: string | null) => void
  aoMover: (etapaId: string, direcao: -1 | 1) => void
  aoRevisorFinaliza: (etapaId: string, valor: boolean) => void
  aoParalela: (etapaId: string, valor: boolean) => void
  /** Partes e parciais (T-71): o que cada botão faz está em `alocacao.ts`. */
  aoDividir: (etapaId: string) => void
  aoParciais: (etapaId: string) => void
  aoDesfazer: (etapaId: string) => void
  aoMoverParte: (parteId: string, direcao: -1 | 1) => void
  aoRemoverParte: (parteId: string) => void
  /** Gravados ao sair do campo (revisão do PR #74, detalhe 3). */
  aoArquivos: (parteId: string, texto: string) => void
  aoPalavras: (parteId: string, texto: string) => void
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

/** Correções (T-76): os botões "Pedir correção ao tradutor" e "Desfazer correção" desta etapa, que gravam na hora. */
export interface CorrecaoDaLinha {
  botoes: BotoesDeCorrecao
  /** Gravando, ou com alteração não salva na janela. */
  desligado: boolean
  /** Por que está desligado (vira a dica do botão). */
  motivoDesligado: string | null
  aoPedir: () => void
  aoDesfazer: () => void
}

/** "Desfazer conclusão" das partes concluídas (T-181, só coordenação): o que cada parte oferece vem de `desfazerDaParte`. */
export interface DesfazerDaLinha {
  /** Por id da parte; sem entrada = sem botão. */
  daParte: ReadonlyMap<string, DesfazerDaParte>
  /** Gravando, ou com alteração não salva na janela. */
  desligado: boolean
  motivoDesligado: string | null
  aoPedir: (parteId: string) => void
}

/** Custo do fornecedor de cada parte concluída (T-85 C): só coordenação e financeiro recebem. */
export interface CustosDaLinha {
  /** Por id da parte. */
  daParte: ReadonlyMap<string, CustoNaTela>
  podeEditar: boolean
  aoInformar: (origem: OrigemDaGravacao, centavos: number) => Promise<void>
  aoVoltar: (origem: OrigemDaGravacao, calculado: { centavos: number; regraId: string | null }) => Promise<void>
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
  custos?: CustosDaLinha
  correcao?: CorrecaoDaLinha
  desfazer?: DesfazerDaLinha
  /** Painel "Parciais", quando aberto nesta etapa. */
  painel: ReactNode
}

const SITUACAO: Record<LinhaDaParte['situacao'], string> = {
  concluida: 'concluída',
  em_andamento: 'em andamento',
  pausado: 'pausada',
  disponivel: '',
}

/**
 * Uma etapa da janela do job (R6, R7, R10-R12 da T-70): caixa "concluído", sigla, executor, prazo e hora; etapa
 * dividida com uma sublinha por parte, com arquivos, palavras, ↑ ↓ × e "Desfazer divisão" (T-71 R3 a R6); botões
 * "Dividir" e "Parciais" na etapa sem divisão (T-71 R1, R7). O que aparece e o que pode ser mexido vem pronto de
 * `linhasDaAlocacao` e das regras de conclusão (T-72).
 */
export function LinhaDaEtapa({
  linha,
  destino,
  listas,
  semFornecedor,
  erros,
  editavel,
  conclusao,
  custos,
  correcao,
  desfazer,
  painel,
  ...acoes
}: Props) {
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
  const botoesDeCorrecao = correcao ? correcao.botoes.pedir || correcao.botoes.desfazer : false
  const botoes = editavel && (linha.podeDividir || linha.podeParciais || linha.podeDesfazer || botoesDeCorrecao)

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

  // T-181: a parte concluída ganha o botão para a coordenação; o que impede aparece em texto ao lado.
  const desfazerDe = (p: LinhaDaParte) => {
    const o = desfazer?.daParte.get(p.id)
    if (!desfazer || !o?.oferece || p.situacao !== 'concluida') return null
    const impedido = o.motivos.length > 0
    const motivo = o.motivos[0] ?? (desfazer.desligado ? desfazer.motivoDesligado : null)
    return (
      <div className="aloc-extra">
        <Botao
          tamanho="linha"
          disabled={impedido || desfazer.desligado}
          title={motivo ?? 'Reabre este serviço para quem o fazia'}
          aria-label={`Desfazer conclusão: ${sigla}${p.rotulo ? ` ${p.rotulo}` : ''}`}
          onClick={() => desfazer.aoPedir(p.id)}
        >
          Desfazer conclusão
        </Botao>
        {motivo && <span className="nota-celula">{motivo}</span>}
      </div>
    )
  }

  // T-176 R3: uma nota só por etapa; o motivo de cada parte fica no title do campo "Executor".
  const partesTravadas = linha.partes.filter((p) => p.tituloDoExecutorTravado)
  const notaDoExecutorTravado =
    editavel && partesTravadas.length > 0
      ? (linha.notaDoPagamento ??
        (linha.dividida
          ? 'Os documentos já começados não trocam de tradutor.'
          : partesTravadas[0].tituloDoExecutorTravado))
      : null

  const custoDe = (p: LinhaDaParte) => {
    const custo = custos?.daParte.get(p.id)
    if (!custos || !custo) return null
    return (
      <CampoDoCusto
        nome={`Custo de ${p.rotulo ? `${sigla} ${p.rotulo}` : sigla}${destino ? ` ${destino}` : ''}`}
        custo={custo}
        podeEditar={custos.podeEditar}
        aoInformar={(centavos) => custos.aoInformar(custo.origem, centavos)}
        aoVoltar={() => (custo.voltar ? custos.aoVoltar(custo.origem, custo.voltar) : Promise.resolve())}
      />
    )
  }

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
            {linha.textoDaDivisao && linha.partes.length > 1 && (
              <span className="nota-celula aloc-resto">{linha.textoDaDivisao}</span>
            )}
          </div>
          {linha.partes.map((p) => (
            <Fragment key={p.id}>
              <div className="aloc-linha aloc-parte">
                {caixaDe(p.id, `Concluído: ${sigla} ${p.rotulo}`)}
                <DaParte parte={p} sigla={sigla} editavel={editavel} acoes={acoes} />
                <CamposDaParte
                  parte={p}
                  sigla={sigla}
                  lista={listas.get(p.id)}
                  editavel={editavel}
                  travado={linha.executorTravadoPeloRevisor}
                  erro={erros.get(p.id) ?? null}
                  acoes={acoes}
                />
                <OrdemDaParte parte={p} sigla={sigla} editavel={editavel && !linha.concluida} acoes={acoes} />
              </div>
              {palavrasDe(p)}
              {custoDe(p)}
              {desfazerDe(p)}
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
            {custoDe(p)}
            {desfazerDe(p)}
          </Fragment>
        ))
      )}

      {notaDoExecutorTravado && (
        <div className="aloc-extra">
          <span className="nota-celula">{notaDoExecutorTravado}</span>
        </div>
      )}

      {linha.avisos.length > 0 && (
        <div className="aloc-extra">
          {linha.avisos.map((a) => (
            <span key={a} className="aviso-texto">
              {a}
            </span>
          ))}
        </div>
      )}

      {painel}

      {(caixas || botoes || semFornecedor) && (
        <div className="aloc-extra">
          {editavel && linha.podeDividir && (
            <Botao
              tamanho="linha"
              title="Dividir esta etapa por arquivos, uma parte por documento"
              onClick={() => acoes.aoDividir(linha.id)}
            >
              Dividir
            </Botao>
          )}
          {editavel && linha.podeParciais && (
            <Botao
              tamanho="linha"
              title="Dividir um arquivo em parciais (PC1, PC2…) por intervalo de páginas"
              onClick={() => acoes.aoParciais(linha.id)}
            >
              Parciais
            </Botao>
          )}
          {editavel && linha.podeDesfazer && (
            <Botao tamanho="linha" onClick={() => acoes.aoDesfazer(linha.id)}>
              Desfazer divisão
            </Botao>
          )}
          {editavel && correcao?.botoes.pedir && (
            <BotaoDeCorrecao
              rotulo={BOTAO_PEDIR_CORRECAO}
              rotuloDeConfirmar={linha.dividida ? CONFIRMAR_PEDIR_CORRECAO_SERVICO_INTEIRO : CONFIRMAR_PEDIR_CORRECAO}
              dica={linha.dividida ? DICA_PEDIR_CORRECAO_SERVICO_INTEIRO : DICA_PEDIR_CORRECAO}
              desligado={correcao.desligado}
              motivoDesligado={correcao.motivoDesligado}
              aoConfirmar={correcao.aoPedir}
            />
          )}
          {editavel && correcao?.botoes.desfazer && (
            <BotaoDeCorrecao
              rotulo={BOTAO_DESFAZER_CORRECAO}
              rotuloDeConfirmar={CONFIRMAR_DESFAZER_CORRECAO}
              dica={DICA_DESFAZER_CORRECAO}
              desligado={correcao.desligado}
              motivoDesligado={correcao.motivoDesligado}
              aoConfirmar={correcao.aoDesfazer}
            />
          )}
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

/**
 * Arquivos (ou PC e páginas), palavras previstas e situação da parte (T-71 R3, R4). Os campos só gravam ao sair, para
 * a etapa não deixar de ser dividida no meio da digitação.
 */
function DaParte({
  parte,
  sigla,
  editavel,
  acoes,
}: {
  parte: LinhaDaParte
  sigla: string
  editavel: boolean
  acoes: AcoesDaLinha
}) {
  const nome = `${sigla} ${parte.rotulo}`
  const idArquivos = `erro-arquivos-${parte.id}`
  const idPalavras = `erro-palavras-${parte.id}`

  let arquivos: ReactNode = <span>{parte.rotulo}</span>
  if (parte.parcialNumero !== null) {
    arquivos = (
      <>
        <span>{parte.rotulo}</span>
        {parte.paginasTexto && <span className="nota-celula">{parte.paginasTexto}</span>}
      </>
    )
  } else if (editavel && parte.podeTrocarArquivos) {
    arquivos = (
      <span className="aloc-arquivo">
        Doc.
        <CampoAoSair
          className="aloc-campo aloc-curto"
          aria-label={`Arquivos de ${sigla}, parte ${parte.numero}`}
          aria-invalid={parte.erroArquivos ? true : undefined}
          aria-describedby={parte.erroArquivos ? idArquivos : undefined}
          valor={parte.arquivosTexto}
          aoSair={(t) => acoes.aoArquivos(parte.id, t)}
        />
      </span>
    )
  }

  let palavras: ReactNode = null
  if (editavel && parte.podeTrocarPalavras) {
    palavras = (
      <span className="aloc-arquivo">
        <CampoAoSair
          className="num aloc-campo aloc-curto"
          inputMode="numeric"
          aria-label={`Palavras de ${nome}`}
          aria-invalid={parte.erroPalavras ? true : undefined}
          aria-describedby={parte.erroPalavras ? idPalavras : undefined}
          valor={parte.palavrasDoCampo}
          aoSair={(t) => acoes.aoPalavras(parte.id, t)}
        />
        pal.
      </span>
    )
  } else if (parte.palavras !== null && parte.palavras > 0) {
    palavras = <span className="nota-celula">{parte.palavras.toLocaleString('pt-BR')} pal.</span>
  }

  return (
    <span className="aloc-etapa">
      {arquivos}
      {palavras}
      {SITUACAO[parte.situacao] && <span className="nota-celula">{SITUACAO[parte.situacao]}</span>}
      {parte.erroArquivos && (
        <span className="campo-erro" id={idArquivos}>
          {parte.erroArquivos}
        </span>
      )}
      {parte.erroPalavras && (
        <span className="campo-erro" id={idPalavras}>
          {parte.erroPalavras}
        </span>
      )}
    </span>
  )
}

/** ↑ ↓ × da parte (T-71 R5, R9). */
function OrdemDaParte({
  parte,
  sigla,
  editavel,
  acoes,
}: {
  parte: LinhaDaParte
  sigla: string
  editavel: boolean
  acoes: AcoesDaLinha
}) {
  if (!editavel) return <span />
  const nome = `${sigla} ${parte.rotulo}`
  return (
    <span className="acoes-linha">
      <Botao
        tamanho="linha"
        disabled={!parte.podeSubir}
        aria-label={`Fazer antes: ${nome}`}
        title="Fazer esta parte antes"
        onClick={() => acoes.aoMoverParte(parte.id, -1)}
      >
        ↑
      </Botao>
      <Botao
        tamanho="linha"
        disabled={!parte.podeDescer}
        aria-label={`Fazer depois: ${nome}`}
        title="Fazer esta parte depois"
        onClick={() => acoes.aoMoverParte(parte.id, 1)}
      >
        ↓
      </Botao>
      <Botao
        tamanho="linha"
        disabled={!parte.podeRemover}
        aria-label={`Remover ${nome}`}
        title={parte.tituloDoRemover}
        onClick={() => acoes.aoRemoverParte(parte.id)}
      >
        ×
      </Botao>
    </span>
  )
}

/** Campo de texto que só avisa ao sair (ou com Enter). Valor trocado por fora substitui o que está no campo. */
function CampoAoSair({
  valor,
  aoSair,
  ...resto
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'type'> & {
  valor: string
  aoSair: (texto: string) => void
}) {
  const [texto, setTexto] = useState(valor)
  const [visto, setVisto] = useState(valor)
  if (valor !== visto) {
    setVisto(valor)
    setTexto(valor)
  }
  const sair = () => {
    if (texto !== valor) aoSair(texto)
  }
  return (
    <input
      type="text"
      autoComplete="off"
      {...resto}
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={sair}
      onKeyDown={(e) => {
        if (e.key === 'Enter') sair()
      }}
    />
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
  // Arquivos e palavras inválidos já aparecem ao lado do próprio campo.
  const doHorario = erro && erro !== parte.erroArquivos && erro !== parte.erroPalavras ? erro : null
  return (
    <>
      <select
        className="aloc-campo"
        aria-label={`Executor de ${nome}`}
        value={parte.executorId ?? ''}
        disabled={!editavel || travado || parte.executorTravado}
        title={parte.tituloDoExecutorTravado ?? undefined}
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
          aria-invalid={doHorario ? true : undefined}
          aria-describedby={doHorario ? idErro : undefined}
          onChange={(e) => acoes.aoHora(parte.id, e.target.value || null)}
        />
        {doHorario && (
          <span className="campo-erro" id={idErro}>
            {doHorario}
          </span>
        )}
      </span>
    </>
  )
}
