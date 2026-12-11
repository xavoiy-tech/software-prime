import { Botao, CampoTexto } from '@/app/ui'
import {
  type BlocoDeTj,
  type ConferenciaDoTj,
  type FolhasDigitadas,
  formatarNumeroTj,
  NOTA_TJ_NA_ASSINATURA,
  type RascunhoDeTj,
  type SugestaoDeNumero,
  TJ_NAO_INFORMADO,
  type TjRepetido,
} from '@/domain/job/tj'

interface Props {
  /** "Nº do TJ · Juramentada (Inglês)". */
  titulo: string
  bloco: BlocoDeTj
  /** R9: antes da hora (espanhol, antes da ASS) a janela não mostra os campos. */
  naAssinatura: boolean
  /** Só a coordenação mexe; os outros casos só leem. */
  editavel: boolean
  rascunho: RascunhoDeTj
  /** O texto do TJ gravado ("0609-0611 Liv B-2026"); vazio = nada gravado. */
  gravado: string
  conferencia: ConferenciaDoTj
  sugestao: SugestaoDeNumero | null
  repetidos: readonly TjRepetido[]
  /** Os números de cada linha de folhas (só com a conferência certa). */
  numeros: readonly number[]
  aoMudarDe: (texto: string) => void
  aoMudarAte: (texto: string) => void
  aoMudarLivro: (texto: string) => void
  aoMudarFolha: (indice: number, campo: keyof FolhasDigitadas, texto: string) => void
  aoUsarSugestao: (numero: number) => void
}

/**
 * Bloco de TJ da janela do job (T-75 R3, R4, R6 a R9): "TJ de", "até" e "Livro", a conferência de um TJ por arquivo, as
 * folhas por número, a sugestão do próximo número e o aviso de número repetido. Só desenha: quem decide é
 * `src/domain/job/tj.ts`. Sem texto de exemplo nos campos: a sugestão vem em nota (docs/12, bug 13).
 */
export function BlocoTj({
  titulo,
  bloco,
  naAssinatura,
  editavel,
  rascunho,
  gravado,
  conferencia,
  sugestao,
  repetidos,
  numeros,
  aoMudarDe,
  aoMudarAte,
  aoMudarLivro,
  aoMudarFolha,
  aoUsarSugestao,
}: Props) {
  return (
    <section className="card" aria-label={titulo}>
      <div className="ficha-campos">
        <span>
          <b>{titulo}</b>
          <span className="nota-celula"> · informado pelo tradutor juramentado</span>
        </span>

        {naAssinatura ? (
          <span className="nota-celula">{NOTA_TJ_NA_ASSINATURA}</span>
        ) : !editavel ? (
          <span className={gravado ? undefined : 'nota-celula'}>{gravado || TJ_NAO_INFORMADO}</span>
        ) : (
          <>
            <div className="grade-form">
              <CampoTexto
                rotulo="TJ de"
                inputMode="numeric"
                value={rascunho.de}
                onChange={(e) => aoMudarDe(e.target.value)}
              />
              <CampoTexto
                rotulo="até"
                inputMode="numeric"
                value={rascunho.ate}
                onChange={(e) => aoMudarAte(e.target.value)}
              />
              <CampoTexto rotulo="Livro" value={rascunho.livro} onChange={(e) => aoMudarLivro(e.target.value)} />
            </div>

            <span
              className={
                conferencia.situacao === 'certo'
                  ? 'exec-ok'
                  : conferencia.situacao === 'errado'
                    ? 'erro'
                    : 'nota-celula'
              }
            >
              {conferencia.texto}
            </span>

            {sugestao && (
              <span className="nota-celula">
                {sugestao.texto}{' '}
                <Botao tamanho="pequeno" onClick={() => aoUsarSugestao(sugestao.numero)}>
                  Usar {formatarNumeroTj(sugestao.numero)}
                </Botao>
              </span>
            )}

            {repetidos.map((r) => (
              <span key={r.numero} className="aviso-texto" role="status">
                {r.texto}
              </span>
            ))}

            {numeros.length > 0 && (
              <div className="ficha-campos">
                <span className="nota-celula">Folhas de cada TJ (opcional)</span>
                {numeros.map((numero, i) => (
                  <div key={numero} className="grade-form">
                    <div>
                      <span className="nota-celula linha-celula">TJ</span>
                      {formatarNumeroTj(numero)}
                      {bloco.arquivos[i] && <span className="nota-celula"> · {bloco.arquivos[i]}</span>}
                    </div>
                    <CampoTexto
                      rotulo="Folha inicial"
                      inputMode="numeric"
                      value={rascunho.folhas[i]?.inicial ?? ''}
                      onChange={(e) => aoMudarFolha(i, 'inicial', e.target.value)}
                    />
                    <CampoTexto
                      rotulo="Folha final"
                      inputMode="numeric"
                      value={rascunho.folhas[i]?.final ?? ''}
                      onChange={(e) => aoMudarFolha(i, 'final', e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
