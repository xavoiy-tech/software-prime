import { Botao, CampoTexto } from '@/app/ui'
import {
  type BlocoDeTj,
  type ConferenciaDoTj,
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
  /** T-198: já usados no mesmo idioma e livro; o Salvar não passa. */
  impedidos: readonly TjRepetido[]
  /** Os demais repetidos: só aviso. */
  repetidos: readonly TjRepetido[]
  /** Um número por arquivo (só com a conferência certa). */
  numeros: readonly number[]
  aoMudarDe: (texto: string) => void
  aoMudarAte: (texto: string) => void
  aoMudarLivro: (texto: string) => void
  aoUsarSugestao: (numero: number) => void
}

/**
 * Bloco de TJ da janela do job (T-75 R3, R4, R6 a R9): "TJ de", "até" e "Livro", a conferência de um TJ por arquivo, a
 * sugestão do próximo número, a recusa ou o aviso de número repetido e, com a conferência certa, o número de TJ de cada arquivo
 * (sem folhas, T-194). Só desenha: quem decide é `src/domain/job/tj.ts`. Sem texto de exemplo nos campos: a sugestão vem em nota (docs/12, bug 13).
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
  impedidos,
  repetidos,
  numeros,
  aoMudarDe,
  aoMudarAte,
  aoMudarLivro,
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

            {impedidos.map((r) => (
              <span key={r.numero} className="erro" role="alert">
                {r.texto}
              </span>
            ))}

            {repetidos.map((r) => (
              <span key={r.numero} className="aviso-texto" role="status">
                {r.texto}
              </span>
            ))}

            {numeros.length > 0 && (
              <div>
                {numeros.map((numero, i) => (
                  <span key={numero} className="linha-celula">
                    TJ {formatarNumeroTj(numero)}
                    {bloco.arquivos[i] && <span className="nota-celula"> · {bloco.arquivos[i]}</span>}
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
