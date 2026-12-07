import { Botao, CaixaMarcar, CampoAreaTexto, CampoSelecao } from '@/app/ui'
import { type ArquivoParaDivisao, escreverRotuloDeArquivos } from '@/domain/partes'

/** O que a pessoa preencheu no painel: fica na janela enquanto ela está aberta (fechar o painel não apaga). */
export interface PedidoDeParciais {
  etapaId: string
  arquivoId: string
  /** "Páginas de cada parcial": uma por linha. */
  texto: string
  replicar: boolean
  erro: string | null
}

interface Props {
  sigla: string
  /** Arquivos do item, na ordem do item. */
  arquivos: readonly ArquivoParaDivisao[]
  pedido: PedidoDeParciais
  aoMudar: (pedido: PedidoDeParciais) => void
  aoCriar: () => void
  aoCancelar: () => void
}

/**
 * Painel "Parciais" da janela do job (T-71 R7; protótipo `pcPanel` l. 1546): arquivo (só com 2 ou mais), as páginas de
 * cada parcial e "Usar as mesmas parciais nas etapas seguintes". Quem lê as páginas e cria as partes é
 * `criarParciaisDaEtapa` (alocacao.ts); nada vai ao banco antes do "Salvar".
 */
export function PainelDeParciais({ sigla, arquivos, pedido, aoMudar, aoCriar, aoCancelar }: Props) {
  const mudar = (m: Partial<PedidoDeParciais>) => aoMudar({ ...pedido, ...m, erro: null })
  return (
    <section className="aloc-parciais" aria-label={`Parciais de ${sigla}`}>
      <b>Parciais (PC) de {sigla}</b>
      <p className="nota-celula">
        Uma parcial por linha, com o intervalo de páginas: 1-69 na 1ª linha (PC1), 70-160 na 2ª (PC2)…
      </p>
      <div className="grade-form">
        {arquivos.length > 1 && (
          <CampoSelecao
            rotulo="Arquivo"
            largura="dupla"
            value={pedido.arquivoId}
            opcoes={arquivos.map((a, k) => {
              const paginas = a.paginasTotais ?? a.paginas
              return {
                valor: a.id,
                rotulo: `${escreverRotuloDeArquivos([k + 1])} · ${a.nome}${paginas ? ` (${paginas} págs.)` : ''}`,
              }
            })}
            onChange={(e) => mudar({ arquivoId: e.target.value })}
          />
        )}
        <CampoAreaTexto
          rotulo="Páginas de cada parcial"
          largura="dupla"
          rows={4}
          value={pedido.texto}
          erro={pedido.erro}
          onChange={(e) => mudar({ texto: e.target.value })}
        />
      </div>
      <CaixaMarcar
        rotulo="Usar as mesmas parciais nas etapas seguintes (revisão, finalização…)"
        checked={pedido.replicar}
        onChange={(e) => mudar({ replicar: e.target.checked })}
      />
      <div className="acoes-linha">
        <Botao tamanho="pequeno" variante="primario" onClick={aoCriar}>
          Criar parciais
        </Botao>
        <Botao tamanho="pequeno" onClick={aoCancelar}>
          Cancelar
        </Botao>
      </div>
    </section>
  )
}
